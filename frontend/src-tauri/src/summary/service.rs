use crate::context::engine::MemoryEngine;
use crate::context::extraction::LlmMemoryExtractor;
use crate::context::model::MemoryBudget;
use crate::database::repositories::meeting_intelligence::NewIntelligenceItem;
use crate::database::repositories::{
    meeting::MeetingsRepository, setting::SettingsRepository, summary::SummaryProcessesRepository,
};
use crate::ollama::metadata::ModelMetadataCache;
use crate::summary::language_detection::detect_summary_language;
use crate::summary::llm_client::LLMProvider;
use crate::summary::metadata::read_detected_summary_language_from_metadata;
use crate::summary::processor::{
    extract_meeting_name_from_markdown, generate_meeting_summary, language_name_from_code,
};
use crate::summary::templates::{self, get_template, Template};
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use tokio_util::sync::CancellationToken;
use tracing::{error, info, warn};

// Global cache for model metadata (5 minute TTL)
static METADATA_CACHE: Lazy<ModelMetadataCache> =
    Lazy::new(|| ModelMetadataCache::new(Duration::from_secs(300)));

// Global registry for cancellation tokens (thread-safe)
static CANCELLATION_REGISTRY: Lazy<Arc<Mutex<HashMap<String, CancellationToken>>>> =
    Lazy::new(|| Arc::new(Mutex::new(HashMap::new())));

/// Strips the first `#` heading line; returns "" if no `#` is found.
fn strip_leading_title(markdown: &str) -> String {
    if let Some(hash_pos) = markdown.find('#') {
        let body_start = markdown[hash_pos..]
            .find('\n')
            .map_or(markdown.len(), |line_end| hash_pos + line_end);
        markdown[body_start..].trim_start().to_string()
    } else {
        String::new()
    }
}

/// Strips the leading H1 (`# Title\n...`) only when the markdown starts with one.
/// No-op on already-stripped values, values starting with `## Subheading`, or values
/// without any heading. Avoids the silent-empty-return case where `strip_leading_title`
/// returns "" for input lacking a leading `#`.
fn strip_title_if_present(markdown: &str) -> String {
    if markdown.trim_start().starts_with("# ") {
        strip_leading_title(markdown)
    } else {
        markdown.to_string()
    }
}

const ENGLISH_CACHE_FIELD: &str = "english_cache";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct SummaryCacheSource {
    transcript_fingerprint: String,
    custom_prompt_fingerprint: String,
    template_id: String,
    template_fingerprint: String,
    token_threshold: usize,
    model_provider: String,
    model_name: String,
    ollama_endpoint: Option<String>,
    custom_openai_endpoint: Option<String>,
    max_tokens: Option<u32>,
    temperature: Option<f32>,
    top_p: Option<f32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct EnglishSummaryCache {
    markdown: String,
    source: SummaryCacheSource,
    output_language: Option<String>,
}

pub(crate) fn stable_text_fingerprint(text: &str) -> String {
    const FNV_OFFSET: u64 = 0xcbf29ce484222325;
    const FNV_PRIME: u64 = 0x100000001b3;

    let mut hash = FNV_OFFSET;
    for byte in text.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(FNV_PRIME);
    }
    format!("{:016x}:{}", hash, text.len())
}

#[allow(clippy::too_many_arguments)]
fn build_summary_cache_source(
    text: &str,
    custom_prompt: &str,
    template_id: &str,
    template_fingerprint: &str,
    token_threshold: usize,
    model_provider: &str,
    model_name: &str,
    ollama_endpoint: Option<&str>,
    custom_openai_endpoint: Option<&str>,
    max_tokens: Option<u32>,
    temperature: Option<f32>,
    top_p: Option<f32>,
) -> SummaryCacheSource {
    SummaryCacheSource {
        transcript_fingerprint: stable_text_fingerprint(text),
        custom_prompt_fingerprint: stable_text_fingerprint(custom_prompt),
        template_id: template_id.to_string(),
        template_fingerprint: template_fingerprint.to_string(),
        token_threshold,
        model_provider: model_provider.to_string(),
        model_name: model_name.to_string(),
        ollama_endpoint: ollama_endpoint.map(str::to_string),
        custom_openai_endpoint: custom_openai_endpoint.map(str::to_string),
        max_tokens,
        temperature,
        top_p,
    }
}

fn template_cache_fingerprint(template: &Template) -> String {
    let rendered_template = format!(
        "{}\n---SECTION-INSTRUCTIONS---\n{}",
        template.to_markdown_structure(),
        template.to_section_instructions()
    );
    stable_text_fingerprint(&rendered_template)
}

fn normalise_summary_language_for_cache(summary_language: Option<&str>) -> Option<String> {
    language_name_from_code(summary_language?.trim()).map(str::to_string)
}

fn build_summary_result_json(
    final_markdown: &str,
    english_markdown: &str,
    source: SummaryCacheSource,
    output_language: Option<&str>,
) -> serde_json::Value {
    serde_json::json!({
        "markdown": strip_title_if_present(final_markdown),
        ENGLISH_CACHE_FIELD: EnglishSummaryCache {
            markdown: english_markdown.to_string(),
            source,
            output_language: normalise_summary_language_for_cache(output_language),
        },
    })
}

/// Parses a `summary_processes.result` JSON blob and extracts a cached English
/// summary only when it was produced from exactly the same source inputs and
/// the user is switching to a different non-English target language.
fn extract_cached_english_markdown(
    raw: &str,
    expected_source: &SummaryCacheSource,
    requested_language: Option<&str>,
) -> Result<Option<String>, serde_json::Error> {
    let requested_language = match normalise_summary_language_for_cache(requested_language) {
        Some(language) if language != "English" => language,
        _ => return Ok(None),
    };

    let value: serde_json::Value = serde_json::from_str(raw)?;
    let Some(cache_value) = value.get(ENGLISH_CACHE_FIELD) else {
        return Ok(None);
    };

    let cache: EnglishSummaryCache = match serde_json::from_value(cache_value.clone()) {
        Ok(cache) => cache,
        Err(_) => return Ok(None),
    };

    if cache.source != *expected_source {
        return Ok(None);
    }

    if cache.output_language.as_deref() == Some(requested_language.as_str()) {
        return Ok(None);
    }

    let markdown = cache.markdown.trim();
    if markdown.is_empty() {
        Ok(None)
    } else {
        Ok(Some(cache.markdown))
    }
}

/// Summary service - handles all summary generation logic
pub struct SummaryService;

/// Fully-resolved runtime configuration for one summary-generation session.
///
/// Shared by per-meeting summary generation and daily brief generation so
/// both flows use the user's currently configured provider, API key, and
/// model-specific context-size limits through the exact same code path.
#[derive(Clone)]
pub(crate) struct ProviderRuntimeConfig {
    pub provider: LLMProvider,
    pub api_key: String,
    pub ollama_endpoint: Option<String>,
    pub custom_openai_endpoint: Option<String>,
    pub custom_openai_max_tokens: Option<u32>,
    pub custom_openai_temperature: Option<f32>,
    pub custom_openai_top_p: Option<f32>,
    /// Maximum tokens of source content allowed in a single provider pass.
    pub token_threshold: usize,
}

/// Resolves provider, credentials, endpoints, and the token threshold for a
/// summary-generation session from the stored user settings.
pub(crate) async fn resolve_provider_runtime_config(
    pool: &SqlitePool,
    model_provider: &str,
    model_name: &str,
) -> Result<ProviderRuntimeConfig, String> {
    // Parse provider
    let provider = LLMProvider::from_str(model_provider)?;

    // Validate and setup api_key, Flexible for Ollama, BuiltInAI, and CustomOpenAI
    let api_key = if provider == LLMProvider::Ollama
        || provider == LLMProvider::BuiltInAI
        || provider == LLMProvider::CustomOpenAI
    {
        // These providers don't require API keys from the standard database column
        String::new()
    } else {
        match SettingsRepository::get_api_key(pool, model_provider).await {
            Ok(Some(key)) if !key.is_empty() => key,
            Ok(None) | Ok(Some(_)) => {
                return Err(format!("API key not found for {}", model_provider));
            }
            Err(e) => {
                return Err(format!(
                    "Failed to retrieve API key for {}: {}",
                    model_provider, e
                ));
            }
        }
    };

    // Get Ollama endpoint if provider is Ollama
    let ollama_endpoint = if provider == LLMProvider::Ollama {
        match SettingsRepository::get_model_config(pool).await {
            Ok(Some(config)) => config.ollama_endpoint,
            Ok(None) => None,
            Err(e) => {
                info!("Failed to retrieve Ollama endpoint: {}, using default", e);
                None
            }
        }
    } else {
        None
    };

    // Get CustomOpenAI config if provider is CustomOpenAI
    let (
        custom_openai_endpoint,
        custom_openai_api_key,
        custom_openai_max_tokens,
        custom_openai_temperature,
        custom_openai_top_p,
    ) = if provider == LLMProvider::CustomOpenAI {
        match SettingsRepository::get_custom_openai_config(pool).await {
            Ok(Some(config)) => {
                info!("✓ Using custom OpenAI endpoint: {}", config.endpoint);
                (
                    Some(config.endpoint),
                    config.api_key,
                    config.max_tokens.map(|t| t as u32),
                    config.temperature,
                    config.top_p,
                )
            }
            Ok(None) => {
                return Err(
                    "Custom OpenAI provider selected but no configuration found".to_string()
                );
            }
            Err(e) => {
                return Err(format!("Failed to retrieve custom OpenAI config: {}", e));
            }
        }
    } else {
        (None, None, None, None, None)
    };

    // For CustomOpenAI, use its API key (if any) instead of the empty string
    let final_api_key = if provider == LLMProvider::CustomOpenAI {
        custom_openai_api_key.unwrap_or_default()
    } else {
        api_key
    };

    // Dynamically fetch context size based on provider and model
    let token_threshold = if provider == LLMProvider::Ollama {
        match METADATA_CACHE
            .get_or_fetch(model_name, ollama_endpoint.as_deref())
            .await
        {
            Ok(metadata) => {
                // Reserve 300 tokens for prompt overhead
                let optimal = metadata.context_size.saturating_sub(300);
                info!(
                    "✓ Using dynamic context for {}: {} tokens (chunk size: {})",
                    model_name, metadata.context_size, optimal
                );
                optimal
            }
            Err(e) => {
                warn!(
                    "Failed to fetch context for {}: {}. Using default 4000",
                    model_name, e
                );
                4000 // Fallback to safe default
            }
        }
    } else if provider == LLMProvider::BuiltInAI {
        // Get model's context size from registry
        use crate::summary::summary_engine::models;
        let model = models::get_model_by_name(model_name)
            .ok_or_else(|| format!("Unknown model: {}", model_name));

        match model {
            Ok(model_def) => {
                // Reserve 300 tokens for prompt overhead
                let optimal = model_def.context_size.saturating_sub(300) as usize;
                info!(
                    "✓ Using BuiltInAI context size: {} tokens (chunk size: {})",
                    model_def.context_size, optimal
                );
                optimal
            }
            Err(e) => {
                warn!("{}, using default 2048", e);
                1748 // 2048 - 300 for overhead
            }
        }
    } else {
        // Cloud providers (OpenAI, Claude, Groq, CustomOpenAI) handle large contexts automatically
        100000 // Effectively unlimited for single-pass processing
    };

    Ok(ProviderRuntimeConfig {
        provider,
        api_key: final_api_key,
        ollama_endpoint,
        custom_openai_endpoint,
        custom_openai_max_tokens,
        custom_openai_temperature,
        custom_openai_top_p,
        token_threshold,
    })
}

impl SummaryService {
    /// Registers a new cancellation token for a meeting
    pub(crate) fn register_cancellation_token(meeting_id: &str) -> CancellationToken {
        let token = CancellationToken::new();
        if let Ok(mut registry) = CANCELLATION_REGISTRY.lock() {
            registry.insert(meeting_id.to_string(), token.clone());
            info!("Registered cancellation token for meeting: {}", meeting_id);
        }
        token
    }

    /// Cancels the summary generation for a meeting
    pub fn cancel_summary(meeting_id: &str) -> bool {
        if let Ok(registry) = CANCELLATION_REGISTRY.lock() {
            if let Some(token) = registry.get(meeting_id) {
                info!("Cancelling summary generation for meeting: {}", meeting_id);
                token.cancel();
                return true;
            }
        }
        warn!(
            "No active summary generation found for meeting: {}",
            meeting_id
        );
        false
    }

    /// Cleans up the cancellation token after processing completes
    pub(crate) fn cleanup_cancellation_token(meeting_id: &str) {
        if let Ok(mut registry) = CANCELLATION_REGISTRY.lock() {
            if registry.remove(meeting_id).is_some() {
                info!("Cleaned up cancellation token for meeting: {}", meeting_id);
            }
        }
    }

    /// Checks whether an in-flight summary generation task is currently active for the given key/meeting.
    pub fn is_active(meeting_id: &str) -> bool {
        if let Ok(registry) = CANCELLATION_REGISTRY.lock() {
            return registry.contains_key(meeting_id);
        }
        false
    }

    async fn read_detected_summary_language(pool: &SqlitePool, meeting_id: &str) -> Option<String> {
        let meeting = match MeetingsRepository::get_meeting_metadata(pool, meeting_id).await {
            Ok(Some(meeting)) => meeting,
            Ok(None) => {
                warn!(
                    "Meeting not found while reading detected summary language: {}",
                    meeting_id
                );
                return None;
            }
            Err(e) => {
                warn!(
                    "Failed to read meeting metadata for detected summary language (meeting_id={}): {}",
                    meeting_id, e
                );
                return None;
            }
        };

        let Some(folder_path) = meeting.folder_path.filter(|p| !p.trim().is_empty()) else {
            return None;
        };

        match read_detected_summary_language_from_metadata(Path::new(&folder_path)) {
            Ok(language) => language,
            Err(e) => {
                warn!(
                    "Failed to read detected summary language metadata for meeting_id={}: {}",
                    meeting_id, e
                );
                None
            }
        }
    }

    fn detect_summary_language_from_text(text: &str) -> Option<String> {
        let transcript_texts = [text.to_string()];
        let detection = detect_summary_language(&transcript_texts);
        match &detection.language {
            Some(language) => {
                info!(
                    "Detected transcript summary language for normalization: {}",
                    language
                );
            }
            None => {
                info!(
                    "Transcript summary language unknown for normalization: {:?}",
                    detection.reason
                );
            }
        }
        detection.language
    }

    /// Processes transcript in the background and generates summary
    ///
    /// This function is designed to be spawned as an async task and does not block
    /// the main thread. It updates the database with progress and results.
    ///
    /// # Arguments
    /// * `_app` - Tauri app handle (for future use)
    /// * `pool` - SQLx connection pool
    /// * `meeting_id` - Unique identifier for the meeting
    /// * `text` - Full transcript text
    /// * `model_provider` - LLM provider name (e.g., "ollama", "openai")
    /// * `model_name` - Specific model (e.g., "gpt-4", "llama3.2:latest")
    /// * `custom_prompt` - Optional user-provided context
    /// * `template_id` - Template identifier (e.g., "daily_standup", "standard_meeting")
    /// * `context_ids` - Context thread ids (continuous meeting context).
    ///   When present, memory extracted from this meeting's summary is merged
    ///   into EACH thread independently after the summary completes — a
    ///   failure in one thread never affects the others or the meeting.
    /// * `prior_context_memory` - Pre-rendered compact context memory blocks
    ///   from earlier meetings of the selected threads (contract §8);
    ///   prepended to `custom_prompt` as supplementary background data.
    pub async fn process_transcript_background<R: tauri::Runtime>(
        _app: AppHandle<R>,
        pool: SqlitePool,
        meeting_id: String,
        text: String,
        model_provider: String,
        model_name: String,
        custom_prompt: String,
        template_id: String,
        summary_language: Option<String>,
        context_ids: Vec<String>,
        prior_context_memory: Option<String>,
    ) {
        let start_time = Instant::now();
        info!(
            "Starting background processing for meeting_id: {}",
            meeting_id
        );

        // Register cancellation token for this meeting
        let cancellation_token = Self::register_cancellation_token(&meeting_id);

        let provider_config =
            match resolve_provider_runtime_config(&pool, &model_provider, &model_name).await {
                Ok(config) => config,
                Err(e) => {
                    update_process_failed(&pool, &meeting_id, &e).await;
                    return;
                }
            };

        // Get app data directory for BuiltInAI provider
        let app_data_dir = crate::brand_paths::resolve_app_data_dir(&_app).ok();

        if let Some(code) = &summary_language {
            info!("📝 Summary language preference: {}", code);
        }

        let detected_summary_language = Self::read_detected_summary_language(&pool, &meeting_id)
            .await
            .or_else(|| Self::detect_summary_language_from_text(&text));

        if let Some(code) = &detected_summary_language {
            info!("📝 Detected transcript summary language: {}", code);
        }

        let template = match templates::get_template(&template_id) {
            Ok(template) => template,
            Err(e) => {
                let err_msg = format!("Failed to load template '{}': {}", template_id, e);
                update_process_failed(&pool, &meeting_id, &err_msg).await;
                return;
            }
        };
        let template_fingerprint = template_cache_fingerprint(&template);

        // Effective prompt (contract §8.1): the pre-rendered compact context
        // memory block is prepended to the user custom prompt as a bounded
        // block. Existing template instructions are never replaced; context is
        // supplementary background data.
        let effective_prompt = crate::context::prompts::build_effective_prompt(
            prior_context_memory.as_deref(),
            &custom_prompt,
        );

        let cache_source = build_summary_cache_source(
            &text,
            &effective_prompt,
            &template_id,
            &template_fingerprint,
            provider_config.token_threshold,
            &model_provider,
            &model_name,
            provider_config.ollama_endpoint.as_deref(),
            provider_config.custom_openai_endpoint.as_deref(),
            provider_config.custom_openai_max_tokens,
            provider_config.custom_openai_temperature,
            provider_config.custom_openai_top_p,
        );

        let cached_english = match SummaryProcessesRepository::get_summary_data(&pool, &meeting_id).await {
            Err(e) => {
                warn!(
                    "Failed to load prior summary row for cache lookup (meeting_id={}): {}. Falling back to full pass-1 generation.",
                    meeting_id, e
                );
                None
            }
            Ok(None) => None,
            Ok(Some(process)) => process.result.and_then(|raw| {
                match extract_cached_english_markdown(
                    &raw,
                    &cache_source,
                    summary_language.as_deref(),
                ) {
                    Ok(opt) => opt,
                    Err(e) => {
                        warn!(
                            "Cached summary result for meeting_id={} is not valid JSON ({}); ignoring cache.",
                            meeting_id, e
                        );
                        None
                    }
                }
            }),
        };

        let client = reqwest::Client::new();
        let result = generate_meeting_summary(
            &client,
            &provider_config.provider,
            &model_name,
            &provider_config.api_key,
            &text,
            &effective_prompt,
            &template_id,
            &template,
            provider_config.token_threshold,
            provider_config.ollama_endpoint.as_deref(),
            provider_config.custom_openai_endpoint.as_deref(),
            provider_config.custom_openai_max_tokens,
            provider_config.custom_openai_temperature,
            provider_config.custom_openai_top_p,
            app_data_dir.as_ref(),
            Some(&cancellation_token),
            summary_language.as_deref(),
            detected_summary_language.as_deref(),
            cached_english.as_deref(),
        )
        .await;

        let duration = start_time.elapsed().as_secs_f64();

        // Clean up cancellation token regardless of outcome
        Self::cleanup_cancellation_token(&meeting_id);

        match result {
            Ok((final_markdown, english_markdown, num_chunks)) => {
                info!(
                    "✓ Successfully processed {} chunks for meeting_id: {}. Duration: {:.2}s",
                    num_chunks, meeting_id, duration
                );
                info!("Final markdown generated ({} chars)", final_markdown.len());

                if let Some(name) =
                    extract_meeting_name_from_markdown(&final_markdown).filter(|n| !n.is_empty())
                {
                    info!("Extracted meeting name from summary: '{}'", name);
                    if let Err(e) =
                        MeetingsRepository::update_meeting_name(&pool, &meeting_id, &name).await
                    {
                        error!("Failed to update meeting name for {}: {}", meeting_id, e);
                    } else {
                        info!("Successfully updated meeting name for {}", meeting_id);
                    }
                }

                let result_json = build_summary_result_json(
                    &final_markdown,
                    &english_markdown,
                    cache_source,
                    summary_language.as_deref(),
                );

                // Update database with completed status
                if let Err(e) = SummaryProcessesRepository::update_process_completed(
                    &pool,
                    &meeting_id,
                    result_json,
                    num_chunks,
                    duration,
                )
                .await
                {
                    error!("Failed to save completed process for {}: {}", meeting_id, e);
                } else {
                    info!("Summary saved successfully for meeting_id: {}", meeting_id);
                }

                // Update continuous context memory in the background when this
                // meeting was summarized with context threads selected. This is
                // secondary enrichment: failures here never affect the meeting,
                // its transcript, or its saved summary. Each selected context
                // updates INDEPENDENTLY — one thread's failure never blocks the
                // others, and persistent memories are never merged.
                if !context_ids.is_empty() {
                    let pool_mem = pool.clone();
                    let client_mem = client.clone();
                    let meeting_id_mem = meeting_id.clone();
                    let english_mem = english_markdown.clone();
                    let model_name_mem = model_name.clone();
                    let app_data_dir_mem = app_data_dir.clone();
                    let provider_config_mem = provider_config.clone();
                    tauri::async_runtime::spawn(async move {
                        let extractor = LlmMemoryExtractor::new(
                            client_mem,
                            provider_config_mem.provider,
                            model_name_mem,
                            provider_config_mem.api_key,
                            provider_config_mem.ollama_endpoint,
                            provider_config_mem.custom_openai_endpoint,
                            provider_config_mem.custom_openai_max_tokens,
                            provider_config_mem.custom_openai_temperature,
                            provider_config_mem.custom_openai_top_p,
                            app_data_dir_mem,
                        );
                        for context_id_mem in context_ids {
                            match MemoryEngine::update_context_after_meeting(
                                &pool_mem,
                                &extractor,
                                &context_id_mem,
                                &meeting_id_mem,
                                &english_mem,
                                MemoryBudget::default(),
                            )
                            .await
                            {
                                Ok(report) => info!(
                                    "Context memory updated (context {}) for meeting {}: added={}, refreshed={}, resolved={}, folded={}, active={}",
                                    context_id_mem,
                                    meeting_id_mem,
                                    report.added,
                                    report.refreshed,
                                    report.resolved,
                                    report.folded,
                                    report.active_items
                                ),
                                Err(e) => warn!(
                                    "Context memory update failed for meeting {} (context {}, other contexts and meeting data unaffected): {}",
                                    meeting_id_mem, context_id_mem, e
                                ),
                            }
                        }
                    });
                }
            }
            Err(e) => {
                // Check if error is due to cancellation
                if e.contains("cancelled") {
                    info!(
                        "Summary generation was cancelled for meeting_id: {}",
                        meeting_id
                    );
                    if let Err(db_err) =
                        SummaryProcessesRepository::update_process_cancelled(&pool, &meeting_id)
                            .await
                    {
                        error!(
                            "Failed to update DB status to cancelled for {}: {}",
                            meeting_id, db_err
                        );
                    }
                } else {
                    update_process_failed(&pool, &meeting_id, &e).await;
                }
            }
        }
    }
}

/// Structured intelligence output schema
#[derive(Debug, Serialize, Deserialize)]
pub struct StructuredIntelligence {
    #[serde(
        rename = "abstract",
        alias = "summary",
        alias = "abstract_text",
        alias = "executive_summary",
        default
    )]
    pub abstract_text: String,
    #[serde(default)]
    pub topics: Vec<IntelligenceItem>,
    #[serde(default)]
    pub decisions: Vec<IntelligenceItem>,
    #[serde(default)]
    pub actions: Vec<IntelligenceItem>,
    #[serde(default)]
    pub questions: Vec<IntelligenceItem>,
    #[serde(default)]
    pub facts: Vec<IntelligenceItem>,
    #[serde(default)]
    pub follow_ups: Vec<IntelligenceItem>,
}

const KNOWN_INTELLIGENCE_KEYS: &[&str] = &[
    "abstract",
    "summary",
    "abstract_text",
    "executive_summary",
    "topics",
    "decisions",
    "actions",
    "questions",
    "facts",
    "follow_ups",
];

/// Parse raw model output into `StructuredIntelligence`, requiring at least one
/// recognized schema key so unrelated JSON objects still fail loudly.
pub(crate) fn parse_structured_intelligence_output(
    raw: &str,
) -> Result<StructuredIntelligence, String> {
    let value: serde_json::Value = crate::summary::intelligence_validation::parse_json_output(raw)?;
    let obj = value
        .as_object()
        .ok_or_else(|| "invalid JSON in model output: expected an object".to_string())?;
    let has_known_key = KNOWN_INTELLIGENCE_KEYS.iter().any(|k| obj.contains_key(*k));
    if !has_known_key {
        return Err(
            "Model response did not match the expected meeting intelligence schema".to_string(),
        );
    }
    serde_json::from_value(value)
        .map_err(|e| format!("invalid meeting intelligence JSON in model output: {}", e))
}

/// Ensure a non-empty, non-fabricating abstract after validation when a local
/// model returns valid schema JSON with an empty abstract on a brief/sparse
/// transcript.
pub(crate) fn ensure_non_empty_abstract(intelligence: &mut StructuredIntelligence) {
    if !intelligence.abstract_text.trim().is_empty() {
        intelligence.abstract_text = intelligence.abstract_text.trim().to_string();
        return;
    }

    let mut parts: Vec<String> = Vec::new();
    let counts = [
        (intelligence.topics.len(), "topic", "topics"),
        (intelligence.decisions.len(), "decision", "decisions"),
        (intelligence.actions.len(), "action item", "action items"),
        (intelligence.questions.len(), "question", "questions"),
        (intelligence.facts.len(), "fact", "facts"),
        (intelligence.follow_ups.len(), "follow-up", "follow-ups"),
    ];
    for (count, singular, plural) in counts {
        if count > 0 {
            parts.push(format!(
                "{} {}",
                count,
                if count == 1 { singular } else { plural }
            ));
        }
    }

    if parts.is_empty() {
        intelligence.abstract_text = "This recording contains brief or fragmented speech with no clear topics, decisions, or action items identified.".to_string();
    } else {
        intelligence.abstract_text = format!(
            "Extracted {} from the meeting transcript.",
            parts.join(", ")
        );
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct IntelligenceItem {
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub confidence: Option<f64>,
    #[serde(default)]
    pub owner: Option<String>,
    #[serde(rename = "dueDate", default)]
    pub due_date: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    /// Request-local evidence references emitted by the model, e.g. `["S3"]`.
    ///
    /// These are meaningless outside this request. The server maps them to real
    /// persisted segment ids; the model is never asked to produce ids it cannot
    /// see. `sourceSegmentIds` is accepted as a legacy alias.
    #[serde(rename = "sourceRefs", default, alias = "sourceSegmentIds")]
    pub source_refs: Vec<String>,
    /// Genuine persisted segment ids, resolved server-side.
    ///
    /// Never populated by the model and never serialized back out; the
    /// frontend reads evidence from the persisted sources table.
    #[serde(skip)]
    pub source_segment_ids: Vec<String>,
    /// True when at least one citation resolved to a real segment.
    #[serde(skip)]
    pub has_evidence: bool,
}

/// Generate structured meeting intelligence from transcript
///
/// This is the Phase 5 entry point for structured intelligence generation.
/// It reuses the existing provider infrastructure and validation pipeline.
pub async fn generate_structured_intelligence(
    app: AppHandle<impl tauri::Runtime>,
    pool: SqlitePool,
    meeting_id: String,
    evidence: crate::summary::intelligence_evidence::EvidenceCatalog,
    provider: String,
    model: String,
    template: Template,
    custom_prompt: Option<String>,
    context_ids: Vec<String>,
) -> Result<StructuredIntelligence, String> {
    use crate::context::prompts::build_effective_prompt;
    use crate::database::repositories::meeting_intelligence::MeetingIntelligenceRepository;

    if evidence.is_empty() {
        return Err("Meeting has no transcript segments to analyse".to_string());
    }

    // Deduplicate context ids while PRESERVING the user's selection order.
    //
    // This previously went through a `HashSet`, whose iteration order is
    // randomised per process. With three or more selected contexts, which two
    // survived `.take(2)` changed between app launches, so the same request
    // produced different prompts on different runs.
    let mut seen_context_ids = std::collections::HashSet::new();
    let context_ids: Vec<String> = context_ids
        .into_iter()
        .map(|c| c.trim().to_string())
        .filter(|c| !c.is_empty())
        .filter(|c| seen_context_ids.insert(c.clone()))
        .take(crate::context::model::MAX_CONTEXTS_PER_SUMMARY)
        .collect();

    let mut memory_blocks: Vec<String> = Vec::new();
    if !context_ids.is_empty() {
        let app_data_dir = crate::brand_paths::resolve_app_data_dir(&app).ok();
        let provider_config = resolve_provider_runtime_config(&pool, &provider, &model).await?;
        let client = reqwest::Client::new();
        let extractor = LlmMemoryExtractor::new(
            client,
            provider_config.provider,
            model.clone(),
            provider_config.api_key,
            provider_config.ollama_endpoint,
            provider_config.custom_openai_endpoint,
            provider_config.custom_openai_max_tokens,
            provider_config.custom_openai_temperature,
            provider_config.custom_openai_top_p,
            app_data_dir,
        );
        let per_context_budget = MemoryBudget {
            context_tokens: (crate::context::model::DEFAULT_CONTEXT_BUDGET_TOKENS
                / context_ids.len().max(1))
            .max(crate::context::model::MIN_CONTEXT_BUDGET_TOKENS),
            ..MemoryBudget::default()
        };
        for context_id in &context_ids {
            match crate::context::load_and_render_context_memory(
                &pool,
                context_id,
                crate::context::model::DEFAULT_MAX_MEMORY_ITEMS,
                per_context_budget,
            )
            .await
            {
                Ok(Some(block)) => memory_blocks.push(block),
                Ok(None) => {}
                Err(e) => {
                    warn!(
                        "Failed to load context memory for meeting {} (context {}, intelligence generation proceeds without it): {}",
                        meeting_id, context_id, e
                    );
                }
            }
        }
    }
    let prior_context_memory = if memory_blocks.is_empty() {
        None
    } else {
        Some(memory_blocks.join("\n\n"))
    };

    // Build the structured intelligence prompt
    let effective_prompt = build_effective_prompt(
        prior_context_memory.as_deref(),
        custom_prompt.as_deref().unwrap_or(""),
    );

    // The transcript is rendered once, as a numbered, evidence-bearing view.
    // It used to be embedded twice — once under a "segments with IDs" heading
    // that contained no ids, then again as raw text — which doubled prompt cost
    // and meant only ~25% of the window held actual meeting content.
    let transcript_view = evidence.render();

    let structured_prompt = format!(
        r#"{}

You are an expert meeting analyst. Extract structured intelligence from the meeting transcript below.

Return ONLY valid JSON matching this exact schema:

{{
  "abstract": "string - 2-3 sentence executive summary of the meeting",
  "topics": [
    {{"text": "string", "confidence": 0.9, "sourceRefs": ["S1", "S2"]}}
  ],
  "decisions": [
    {{"text": "string", "confidence": 0.95, "sourceRefs": ["S3"]}}
  ],
  "actions": [
    {{"text": "string", "confidence": 0.9, "owner": "string or null", "dueDate": "ISO8601 date or null", "status": "string or null", "sourceRefs": ["S4"]}}
  ],
  "questions": [
    {{"text": "string", "confidence": 0.8, "sourceRefs": ["S5"]}}
  ],
  "facts": [
    {{"text": "string", "confidence": 0.95, "sourceRefs": ["S6"]}}
  ],
  "follow_ups": [
    {{"text": "string", "confidence": 0.85, "sourceRefs": ["S7"]}}
  ]
}}

RULES:
1. "sourceRefs" MUST contain the bracketed reference labels shown in the transcript, for example ["S1"]. Copy them exactly.
2. NEVER invent, guess, or reconstruct a reference. Only use labels that appear in the transcript below. A reference that does not exist is discarded.
3. If you cannot point to supporting text for an item, return an empty "sourceRefs" array for that item rather than guessing.
4. "confidence" MUST be a number between 0.0 and 1.0.
5. "dueDate" MUST be an ISO8601 date such as "2026-01-31", or null. Never return vague wording like "next Friday" or "soon".
6. "status" MUST be one of: "open", "in_progress", "done", "blocked" — or null.
7. "owner" is the person's name exactly as spoken, or null.
8. Actions should be specific and actionable with clear ownership when stated.
9. Decisions are explicit commitments or resolutions made during the meeting.
10. Questions are unresolved questions raised during the meeting.
11. Facts are verifiable statements made during the meeting.
12. Follow-ups are items requiring future action or investigation.
13. Topics are the main themes discussed.
14. "abstract" MUST always be a concise non-empty string (1-3 sentences). Even if the transcript is brief, casual, or fragmented, briefly describe what was captured without inventing details.

TRANSCRIPT (each line begins with a citable reference label):

{}"#,
        effective_prompt, transcript_view
    );

    // Get provider config
    let provider_config = resolve_provider_runtime_config(&pool, &provider, &model).await?;
    let app_data_dir = crate::brand_paths::resolve_app_data_dir(&app).ok();

    // Generate using the existing summary infrastructure
    let client = reqwest::Client::new();

    // For structured intelligence, we use a single-pass generation since it's structured output
    let result = generate_structured_output(
        &client,
        &provider_config,
        &model,
        &structured_prompt,
        provider_config.token_threshold,
        provider_config.ollama_endpoint.as_deref(),
        provider_config.custom_openai_endpoint.as_deref(),
        provider_config.custom_openai_max_tokens,
        provider_config.custom_openai_temperature,
        provider_config.custom_openai_top_p,
        app_data_dir.as_ref(),
    )
    .await?;

    // Parse and validate the structured output.
    //
    // Tolerant of ```json fences, surrounding prose, and common summary key
    // aliases. Unrelated or genuinely malformed output still fails loudly,
    // while valid schema JSON with an empty abstract (e.g. a brief or
    // fragmented test recording) gets a factual, non-fabricating fallback so
    // Overview and Tasks render cleanly instead of crashing.
    let intelligence: StructuredIntelligence = parse_structured_intelligence_output(&result)?;

    // Resolve evidence references and validate every model-supplied field.
    let mut validated_intelligence = resolve_and_validate_intelligence(&evidence, intelligence);
    if validated_intelligence.abstract_text.trim().is_empty() {
        warn!(
            "Meeting intelligence for {} returned valid schema JSON ({} chars) with an empty abstract; applying factual fallback",
            meeting_id,
            result.len()
        );
    }
    ensure_non_empty_abstract(&mut validated_intelligence);

    // Persist the intelligence.
    //
    // The abstract and the items are written in ONE transaction. They used to be
    // two autocommit calls, so a failure between them left a freshly generated
    // abstract above the previous run's items.
    let abstract_text = validated_intelligence.abstract_text.clone();
    let items = collect_persisted_items(&validated_intelligence);

    MeetingIntelligenceRepository::replace_all(
        &pool,
        &meeting_id,
        Some(abstract_text.as_str()),
        Some(&provider),
        Some(&model),
        items,
    )
    .await
    .map_err(|e| format!("Failed to save intelligence: {}", e))?;

    Ok(validated_intelligence)
}

/// Resolve evidence references and normalise every model-supplied field.
///
/// # Evidence policy
///
/// A citation that resolves becomes a genuine source link. A citation that does
/// not resolve is **dropped**, never substituted. An item that ends up with no
/// citations is **retained as explicitly unverified** — it is stored with zero
/// sources and the UI hides its Source affordance.
///
/// The previous behaviour deleted every decision, action, question, fact and
/// follow-up whose ids failed to resolve. Because the model was never shown the
/// ids, that deleted essentially all of them and left Tasks permanently empty,
/// while reporting success.
pub(crate) fn resolve_and_validate_intelligence(
    catalog: &crate::summary::intelligence_evidence::EvidenceCatalog,
    mut intelligence: StructuredIntelligence,
) -> StructuredIntelligence {
    let mut unresolved_refs = 0usize;

    for item in intelligence
        .topics
        .iter_mut()
        .chain(intelligence.decisions.iter_mut())
        .chain(intelligence.actions.iter_mut())
        .chain(intelligence.questions.iter_mut())
        .chain(intelligence.facts.iter_mut())
        .chain(intelligence.follow_ups.iter_mut())
    {
        let text = match crate::summary::intelligence_validation::normalize_text(&item.text) {
            Some(t) => t,
            // An item with no text is not intelligence; drop just this one.
            None => {
                item.text = String::new();
                continue;
            }
        };
        item.text = text;
        item.confidence =
            crate::summary::intelligence_validation::clamp_confidence(item.confidence);
        item.owner =
            crate::summary::intelligence_validation::normalize_owner(item.owner.as_deref());
        item.due_date =
            crate::summary::intelligence_validation::normalize_due_date(item.due_date.as_deref());
        item.status =
            crate::summary::intelligence_validation::normalize_status(item.status.as_deref());

        let (resolved, errors) = catalog.resolve_all(&item.source_refs);
        unresolved_refs += errors.len();
        item.source_segment_ids = resolved;
        item.has_evidence = !item.source_segment_ids.is_empty();
    }

    // Drop only genuinely empty items, across every category.
    for list in [
        &mut intelligence.topics,
        &mut intelligence.decisions,
        &mut intelligence.actions,
        &mut intelligence.questions,
        &mut intelligence.facts,
        &mut intelligence.follow_ups,
    ] {
        list.retain(|item| !item.text.trim().is_empty());
    }

    if unresolved_refs > 0 {
        warn!(
            "Meeting intelligence: {} evidence reference(s) from the model did not match any \
             transcript segment and were discarded. Affected items are stored without a source link.",
            unresolved_refs
        );
    }

    intelligence
}

/// Flatten validated intelligence into rows for persistence, in a stable order.
pub(crate) fn collect_persisted_items(
    intelligence: &StructuredIntelligence,
) -> Vec<NewIntelligenceItem> {
    let mut items = Vec::new();
    for (kind, list) in [
        ("topic", &intelligence.topics),
        ("decision", &intelligence.decisions),
        ("action", &intelligence.actions),
        ("question", &intelligence.questions),
        ("fact", &intelligence.facts),
        ("follow_up", &intelligence.follow_ups),
    ] {
        for item in list {
            items.push(NewIntelligenceItem {
                kind: kind.to_string(),
                text: item.text.clone(),
                confidence: item.confidence,
                owner: item.owner.clone(),
                due_date: item.due_date.clone(),
                status: item.status.clone(),
                sources: item.source_segment_ids.clone(),
            });
        }
    }
    items
}

/// Generate structured JSON output from the LLM
pub async fn generate_structured_output(
    client: &reqwest::Client,
    provider_config: &crate::summary::service::ProviderRuntimeConfig,
    model: &str,
    prompt: &str,
    token_threshold: usize,
    ollama_endpoint: Option<&str>,
    custom_openai_endpoint: Option<&str>,
    custom_openai_max_tokens: Option<u32>,
    custom_openai_temperature: Option<f32>,
    custom_openai_top_p: Option<f32>,
    app_data_dir: Option<&std::path::PathBuf>,
) -> Result<String, String> {
    use crate::summary::llm_client::{generate_summary, LLMProvider};
    use crate::summary::processor::chunk_text;

    // Chunk the prompt if needed
    let chunks = chunk_text(prompt, token_threshold, 1000);

    // For structured output, we send the full prompt (or first chunk if it fits)
    let input = if chunks.len() == 1 {
        chunks[0].clone()
    } else {
        // If too long, we need a different approach - for now use first chunk with instruction
        format!(
            "{}\n\n[TRUNCATED - transcript too long for single pass, process first portion]",
            chunks[0]
        )
    };

    // Use the LLM client with a JSON response format instruction
    let json_instruction = "\n\nIMPORTANT: Return ONLY valid JSON. No markdown formatting, no explanations, no extra text. The response must be parsable as JSON.";
    let full_prompt = format!("{}{}", input, json_instruction);

    // Use the existing generate_summary function
    let system_prompt =
        "You are a precise JSON generator. Output only valid JSON matching the requested schema.";

    generate_summary(
        client,
        &provider_config.provider,
        model,
        &provider_config.api_key,
        system_prompt,
        &full_prompt,
        ollama_endpoint,
        custom_openai_endpoint,
        custom_openai_max_tokens,
        custom_openai_temperature,
        custom_openai_top_p,
        app_data_dir,
        None, // cancellation_token
    )
    .await
}

/// Validate intelligence provenance - ensure all source segment IDs exist and belong to this meeting
pub async fn validate_intelligence_provenance(
    pool: &SqlitePool,
    meeting_id: &str,
    mut intelligence: StructuredIntelligence,
) -> Result<StructuredIntelligence, String> {
    // Collect all unique source segment IDs
    let mut all_source_ids = std::collections::HashSet::new();
    for item in &intelligence.topics {
        all_source_ids.extend(item.source_segment_ids.iter().cloned());
    }
    for item in &intelligence.decisions {
        all_source_ids.extend(item.source_segment_ids.iter().cloned());
    }
    for item in &intelligence.actions {
        all_source_ids.extend(item.source_segment_ids.iter().cloned());
    }
    for item in &intelligence.questions {
        all_source_ids.extend(item.source_segment_ids.iter().cloned());
    }
    for item in &intelligence.facts {
        all_source_ids.extend(item.source_segment_ids.iter().cloned());
    }
    for item in &intelligence.follow_ups {
        all_source_ids.extend(item.source_segment_ids.iter().cloned());
    }

    if all_source_ids.is_empty() {
        return Ok(intelligence);
    }

    // Query database to verify all segments exist and belong to this meeting
    let placeholders = all_source_ids
        .iter()
        .map(|_| "?")
        .collect::<Vec<_>>()
        .join(",");
    let query = format!(
        "SELECT id FROM transcripts WHERE meeting_id = ? AND id IN ({})",
        placeholders
    );

    let mut q = sqlx::query_as::<_, (String,)>(&query).bind(meeting_id);
    for id in &all_source_ids {
        q = q.bind(id);
    }
    let valid_segments: Vec<(String,)> = q
        .fetch_all(pool)
        .await
        .map_err(|e| format!("Failed to validate provenance: {}", e))?;

    let valid_ids: std::collections::HashSet<String> =
        valid_segments.into_iter().map(|(id,)| id).collect();

    // Filter out invalid source IDs from each item.
    //
    // Policy: an id that does not belong to this meeting is discarded, but the
    // ITEM IS KEPT. The previous code additionally deleted every item left with
    // no sources, which silently removed all decisions, actions, questions,
    // facts and follow-ups whenever the model's ids failed to resolve -- and the
    // model was never shown the real ids, so that was the normal case.
    let filter_sources = |item: &mut IntelligenceItem| {
        item.source_segment_ids.retain(|id| valid_ids.contains(id));
        item.has_evidence = !item.source_segment_ids.is_empty();
    };

    for item in &mut intelligence.topics {
        filter_sources(item);
    }
    for item in &mut intelligence.decisions {
        filter_sources(item);
    }
    for item in &mut intelligence.actions {
        filter_sources(item);
    }
    for item in &mut intelligence.questions {
        filter_sources(item);
    }
    for item in &mut intelligence.facts {
        filter_sources(item);
    }
    for item in &mut intelligence.follow_ups {
        filter_sources(item);
    }

    // An item with no resolvable evidence is retained as explicitly unverified:
    // it is stored with zero sources and the UI hides its Source affordance.
    // Dropping a real decision is worse than showing one without a link.

    Ok(intelligence)
}

/// Updates the summary process status to failed with error message
///
/// # Arguments
/// * `pool` - SQLx connection pool
/// * `meeting_id` - Meeting identifier
/// * `error_msg` - Error message to store
async fn update_process_failed(pool: &SqlitePool, meeting_id: &str, error_msg: &str) {
    error!(
        "Processing failed for meeting_id {}: {}",
        meeting_id, error_msg
    );
    if let Err(e) =
        SummaryProcessesRepository::update_process_failed(pool, meeting_id, error_msg).await
    {
        error!(
            "Failed to update DB status to failed for {}: {}",
            meeting_id, e
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_strip_leading_title_with_body() {
        let input = "# Meeting Title\nThis is the body.\nMore content.";
        let result = strip_leading_title(input);
        assert_eq!(result, "This is the body.\nMore content.");
    }

    #[test]
    fn test_strip_leading_title_only() {
        let input = "# Meeting Title";
        let result = strip_leading_title(input);
        assert_eq!(result, "");
    }

    #[test]
    fn test_strip_leading_title_no_heading() {
        let input = "No heading here.\nJust body.";
        let result = strip_leading_title(input);
        assert_eq!(result, "");
    }

    #[test]
    fn test_strip_leading_title_multiline_body() {
        let input = "# Title\n## Subheading\nParagraph 1\n\nParagraph 2";
        let result = strip_leading_title(input);
        assert_eq!(result, "## Subheading\nParagraph 1\n\nParagraph 2");
    }

    #[test]
    fn test_strip_leading_title_empty_after_heading() {
        let input = "# Title\n";
        let result = strip_leading_title(input);
        assert_eq!(result, "");
    }

    #[test]
    fn test_strip_leading_title_whitespace_after_heading() {
        let input = "# Title\n   \n Body with leading spaces";
        let result = strip_leading_title(input);
        assert_eq!(result, "Body with leading spaces");
    }

    #[test]
    fn test_strip_title_if_present_preserves_already_stripped() {
        assert_eq!(
            strip_title_if_present("## Action Items\nfoo"),
            "## Action Items\nfoo"
        );
    }

    #[test]
    fn test_strip_title_if_present_strips_leading_h1() {
        assert_eq!(
            strip_title_if_present("# Meeting Title\n## Action Items\nfoo"),
            "## Action Items\nfoo"
        );
    }

    #[test]
    fn test_strip_title_if_present_no_heading_preserved() {
        // Distinct from strip_leading_title which returns "" — this preserves input.
        assert_eq!(strip_title_if_present("Just body text"), "Just body text");
    }

    #[test]
    fn test_strip_title_if_present_hash_no_space_preserved() {
        // `#NoSpace` is not a markdown H1 — preserve.
        assert_eq!(strip_title_if_present("#NoSpace\nbody"), "#NoSpace\nbody");
    }

    #[test]
    fn test_strip_title_if_present_mid_document_h1_preserved() {
        // H1 after body content must NOT be stripped — guards the asymmetry where
        // extract_meeting_name_from_markdown scans every line for "# ".
        let input = "Some paragraph\n\n# H1 on line 3\n## Section\nbody";
        assert_eq!(strip_title_if_present(input), input);
    }

    #[test]
    fn test_strip_title_if_present_leading_whitespace_h1_stripped() {
        assert_eq!(
            strip_title_if_present("  # Title\n## Section\nbody"),
            "## Section\nbody"
        );
    }

    fn sample_cache_source() -> SummaryCacheSource {
        let template_fingerprint = stable_text_fingerprint("standard template prompt");
        build_summary_cache_source(
            "transcript body",
            "custom prompt",
            "standard_meeting",
            &template_fingerprint,
            3700,
            "ollama",
            "gemma3:1b",
            Some("http://localhost:11434"),
            None,
            None,
            None,
            None,
        )
    }

    fn test_template(section_title: &str) -> Template {
        Template {
            name: "Test".to_string(),
            description: "Test template".to_string(),
            sections: vec![crate::summary::templates::TemplateSection {
                title: section_title.to_string(),
                instruction: "Summarize this section".to_string(),
                format: "paragraph".to_string(),
                item_format: None,
                example_item_format: None,
            }],
        }
    }

    #[test]
    fn test_template_cache_fingerprint_changes_with_rendered_template() {
        assert_ne!(
            template_cache_fingerprint(&test_template("Summary")),
            template_cache_fingerprint(&test_template("Decisions"))
        );
    }

    #[test]
    fn test_legacy_english_markdown_field_is_cache_miss() {
        let raw = serde_json::json!({
            "markdown": "translated",
            "english_markdown": "# Old English\nBody"
        })
        .to_string();

        assert_eq!(
            extract_cached_english_markdown(&raw, &sample_cache_source(), Some("de")).unwrap(),
            None
        );
    }

    #[test]
    fn test_matching_source_changed_translation_target_reuses_cache() {
        let source = sample_cache_source();
        let raw = build_summary_result_json(
            "# Reunion\n## Points\nBonjour",
            "# Meeting\n## Points\nHello",
            source.clone(),
            Some("fr"),
        )
        .to_string();

        assert_eq!(
            extract_cached_english_markdown(&raw, &source, Some("de")).unwrap(),
            Some("# Meeting\n## Points\nHello".to_string())
        );
    }

    #[test]
    fn test_same_language_regeneration_rejects_cache() {
        let source = sample_cache_source();
        let raw = build_summary_result_json(
            "# Reunion\n## Points\nBonjour",
            "# Meeting\n## Points\nHello",
            source.clone(),
            Some("fr"),
        )
        .to_string();

        assert_eq!(
            extract_cached_english_markdown(&raw, &source, Some("fr")).unwrap(),
            None
        );
    }

    #[test]
    fn test_changed_summary_inputs_reject_cache() {
        let source = sample_cache_source();
        let template_fingerprint = source.template_fingerprint.clone();
        let raw = build_summary_result_json(
            "# Reunion\n## Points\nBonjour",
            "# Meeting\n## Points\nHello",
            source,
            Some("fr"),
        )
        .to_string();

        let changed_sources = [
            build_summary_cache_source(
                "changed transcript",
                "custom prompt",
                "standard_meeting",
                &template_fingerprint,
                3700,
                "ollama",
                "gemma3:1b",
                Some("http://localhost:11434"),
                None,
                None,
                None,
                None,
            ),
            build_summary_cache_source(
                "transcript body",
                "changed prompt",
                "standard_meeting",
                &template_fingerprint,
                3700,
                "ollama",
                "gemma3:1b",
                Some("http://localhost:11434"),
                None,
                None,
                None,
                None,
            ),
            build_summary_cache_source(
                "transcript body",
                "custom prompt",
                "daily_standup",
                &template_fingerprint,
                3700,
                "ollama",
                "gemma3:1b",
                Some("http://localhost:11434"),
                None,
                None,
                None,
                None,
            ),
            build_summary_cache_source(
                "transcript body",
                "custom prompt",
                "standard_meeting",
                &template_fingerprint,
                3700,
                "openai",
                "gemma3:1b",
                Some("http://localhost:11434"),
                None,
                None,
                None,
                None,
            ),
            build_summary_cache_source(
                "transcript body",
                "custom prompt",
                "standard_meeting",
                &template_fingerprint,
                3700,
                "ollama",
                "qwen2.5:3b",
                Some("http://localhost:11434"),
                None,
                None,
                None,
                None,
            ),
            build_summary_cache_source(
                "transcript body",
                "custom prompt",
                "standard_meeting",
                &template_fingerprint,
                3700,
                "ollama",
                "gemma3:1b",
                Some("http://localhost:11500"),
                None,
                None,
                None,
                None,
            ),
            build_summary_cache_source(
                "transcript body",
                "custom prompt",
                "standard_meeting",
                &template_fingerprint,
                3700,
                "ollama",
                "gemma3:1b",
                Some("http://localhost:11434"),
                Some("https://custom.example/v1"),
                Some(2048),
                Some(0.2),
                Some(0.9),
            ),
        ];

        for changed_source in changed_sources {
            assert_eq!(
                extract_cached_english_markdown(&raw, &changed_source, Some("de")).unwrap(),
                None
            );
        }
    }

    #[test]
    fn test_changed_template_content_rejects_cache() {
        let source = sample_cache_source();
        let raw = build_summary_result_json(
            "# Reunion\n## Points\nBonjour",
            "# Meeting\n## Points\nHello",
            source.clone(),
            Some("fr"),
        )
        .to_string();

        let changed_template = SummaryCacheSource {
            template_fingerprint: stable_text_fingerprint("changed template prompt"),
            ..source
        };

        assert_eq!(
            extract_cached_english_markdown(&raw, &changed_template, Some("de")).unwrap(),
            None
        );
    }

    #[test]
    fn test_changed_token_threshold_rejects_cache() {
        let source = sample_cache_source();
        let raw = build_summary_result_json(
            "# Reunion\n## Points\nBonjour",
            "# Meeting\n## Points\nHello",
            source.clone(),
            Some("fr"),
        )
        .to_string();

        let changed_threshold = SummaryCacheSource {
            token_threshold: 8192,
            ..source
        };

        assert_eq!(
            extract_cached_english_markdown(&raw, &changed_threshold, Some("de")).unwrap(),
            None
        );
    }

    #[test]
    fn test_changed_custom_prompt_rejects_cache() {
        let source = sample_cache_source();
        let raw = build_summary_result_json(
            "# Reunion\n## Points\nBonjour",
            "# Meeting\n## Points\nHello",
            source.clone(),
            Some("fr"),
        )
        .to_string();

        // The effective prompt includes prior context memory (contract §8.1);
        // a change to it must invalidate the cached English summary.
        let changed_prompt = SummaryCacheSource {
            custom_prompt_fingerprint: stable_text_fingerprint("CONTEXT BLOCK\n---\ncustom prompt"),
            ..source
        };

        assert_eq!(
            extract_cached_english_markdown(&raw, &changed_prompt, Some("de")).unwrap(),
            None
        );
    }

    #[test]
    fn test_result_json_strips_display_markdown_but_keeps_cache_title() {
        let result = build_summary_result_json(
            "# Translated Title\n## Decisions\nDone",
            "# English Title\n## Decisions\nDone",
            sample_cache_source(),
            Some("fr"),
        );

        assert_eq!(result["markdown"], "## Decisions\nDone");
        assert_eq!(
            result["english_cache"]["markdown"],
            "# English Title\n## Decisions\nDone"
        );
    }

    #[test]
    fn test_extract_cached_english_from_malformed_json_errors() {
        let raw = r#"{ not valid json"#;
        assert!(extract_cached_english_markdown(raw, &sample_cache_source(), Some("de")).is_err());
    }

    #[test]
    fn test_parse_structured_intelligence_empty_abstract_fallback() {
        let raw = r#"{"abstract": "", "topics": [], "decisions": [], "actions": [], "questions": [], "facts": [], "follow_ups": []}"#;
        let mut parsed =
            parse_structured_intelligence_output(raw).expect("valid schema JSON must parse");
        ensure_non_empty_abstract(&mut parsed);
        assert!(parsed.abstract_text.contains("brief or fragmented"));
    }

    #[test]
    fn test_parse_structured_intelligence_empty_abstract_with_items() {
        let raw = r#"{"abstract": "   ", "actions": [{"text": "Send deck", "confidence": 0.9}]}"#;
        let mut parsed =
            parse_structured_intelligence_output(raw).expect("valid schema JSON must parse");
        ensure_non_empty_abstract(&mut parsed);
        assert_eq!(parsed.actions.len(), 1);
        assert!(parsed.abstract_text.contains("1 action item"));
    }

    #[test]
    fn test_parse_structured_intelligence_accepts_summary_alias() {
        let raw = r#"```json
{"summary": "Quick check-in on release timeline.", "topics": []}
```"#;
        let mut parsed =
            parse_structured_intelligence_output(raw).expect("summary alias must parse");
        ensure_non_empty_abstract(&mut parsed);
        assert_eq!(parsed.abstract_text, "Quick check-in on release timeline.");
    }

    #[test]
    fn test_parse_structured_intelligence_rejects_unrelated_json() {
        assert!(parse_structured_intelligence_output("{}").is_err());
        assert!(parse_structured_intelligence_output(r#"{"foo": "bar"}"#).is_err());
    }
}
