/**
 * Shared user-facing error parser for AI generation actions
 * (Context Memory Rebuild, Meeting Summary, Meeting Intelligence, Daily Brief).
 *
 * Strips internal Rust/UUID wrappers and local filesystem paths so users get
 * clear, actionable guidance instead of raw developer stack strings.
 */

export type AiErrorKind =
  | 'missing_model'
  | 'provider_unreachable'
  | 'missing_api_key'
  | 'empty_transcript'
  | 'generic';

export interface ParsedAiError {
  kind: AiErrorKind;
  title: string;
  description: string;
  modelName?: string;
  showModelLibraryAction: boolean;
}

const FRIENDLY_MODEL_NAMES: Record<string, string> = {
  'qwen3.5:4b': 'Qwen 3.5 4B',
  'qwen3.5:2b': 'Qwen 3.5 2B',
  'gemma3:4b': 'Gemma 3 4B',
  'gemma3:1b': 'Gemma 3 1B',
  'parakeet-tdt-0.6b-v3-int8': 'Parakeet v3 (Lightning)',
  'parakeet-tdt-0.6b-v2-int8': 'Parakeet v2 (Compact)',
};

function friendlyModelLabel(rawModel: string | undefined): string {
  if (!rawModel) return 'your configured summary model';
  const normalized = rawModel.trim().toLowerCase();
  return FRIENDLY_MODEL_NAMES[normalized] ?? rawModel.trim();
}

function extractRawMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string') return msg;
  }
  return String(error ?? '');
}

function stripInternalNoise(message: string): string {
  return message
    // Strip repetitive Context Memory / extraction wrappers with internal UUIDs
    .replace(/^Context memory rebuild failed:\s*/i, '')
    .replace(/^context memory extraction failed for meeting [a-z0-9-]+(?:\s*\(context [a-z0-9-]+\))?:\s*/i, '')
    // Strip Windows/POSIX file paths pointing at local GGUF or model directories
    .replace(/[A-Za-z]:\\[^\s'"()]+/g, '')
    .replace(/\/(?:Users|home|var|tmp|opt)\/[^\s'"()]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function parseAiActionError(
  error: unknown,
  fallbackTitle = 'Action failed',
): ParsedAiError {
  const raw = extractRawMessage(error).trim();
  const lower = raw.toLowerCase();

  // 1. Missing / not-yet-downloaded local summary model
  if (
    lower.includes('model file not found') ||
    lower.includes('please download the model') ||
    lower.includes('not downloaded') ||
    lower.includes('model is required') ||
    lower.includes('"model":"required"') ||
    lower.includes('no llm settings configured') ||
    lower.includes('no summary model configured')
  ) {
    const quotedModel = raw.match(/model\s+['"`]([^'"`]+)['"`]/i)?.[1];
    const label = friendlyModelLabel(quotedModel);
    return {
      kind: 'missing_model',
      title: 'Summary model not downloaded',
      description: `Download ${label} (or choose another summary provider) in Settings → Models, then try again.`,
      modelName: quotedModel,
      showModelLibraryAction: true,
    };
  }

  // 2. Local provider (Ollama / custom endpoint) unreachable
  if (
    lower.includes('connection refused') ||
    lower.includes('failed to connect') ||
    lower.includes('econnrefused') ||
    lower.includes('ollama') && (lower.includes('unreachable') || lower.includes('not running') || lower.includes('timed out'))
  ) {
    return {
      kind: 'provider_unreachable',
      title: 'Summary provider unreachable',
      description: 'Start Ollama (or check your endpoint) in Settings → Summary, or switch to Built-in AI in Settings → Models.',
      showModelLibraryAction: true,
    };
  }

  // 3. Missing or invalid cloud API key
  if (
    lower.includes('api key') ||
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    lower.includes('authentication failed')
  ) {
    return {
      kind: 'missing_api_key',
      title: 'API key required',
      description: 'Add a valid API key in Settings → Summary, or switch to Built-in AI in Settings → Models for offline use.',
      showModelLibraryAction: true,
    };
  }

  // 4. Empty transcript
  if (lower.includes('no transcript') || lower.includes('empty transcript')) {
    return {
      kind: 'empty_transcript',
      title: 'Transcript required',
      description: 'Record or import speech into this meeting before generating AI insights.',
      showModelLibraryAction: false,
    };
  }

  const cleaned = stripInternalNoise(raw);
  return {
    kind: 'generic',
    title: fallbackTitle,
    description: cleaned || 'Something went wrong while running this AI action. Please try again.',
    showModelLibraryAction: false,
  };
}
