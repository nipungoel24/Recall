'use client';

import React, { useState, useEffect } from 'react';
import { useConfig } from '@/contexts/ConfigContext';
import { ParakeetModelManager } from '@/components/ParakeetModelManager';
import { ModelManager as WhisperModelManager } from '@/components/WhisperModelManager';
import { BuiltInModelManager } from '@/components/BuiltInModelManager';
import { ShieldCheck, Cpu, Mic, Sparkles, HardDrive, CheckCircle2, Cloud } from 'lucide-react';
import { getModelDisplayName } from '@/lib/parakeet';
import { invoke } from '@tauri-apps/api/core';
import { toast } from 'sonner';

type LibraryTab = 'transcription' | 'summary';
type TranscriptionFamily = 'parakeet' | 'whisper';

interface ModelLibraryProps {
  initialSection?: LibraryTab;
}

export function ModelLibrary({ initialSection = 'transcription' }: ModelLibraryProps) {
  const { transcriptModelConfig, setTranscriptModelConfig, modelConfig, setModelConfig } = useConfig();
  const [activeTab, setActiveTab] = useState<LibraryTab>(initialSection);
  const [transcriptionFamily, setTranscriptionFamily] = useState<TranscriptionFamily>(
    transcriptModelConfig.provider === 'localWhisper' ? 'whisper' : 'parakeet'
  );

  useEffect(() => {
    setActiveTab(initialSection);
  }, [initialSection]);

  const handleParakeetSelect = (modelName: string) => {
    setTranscriptModelConfig(prev => ({
      ...prev,
      provider: 'parakeet',
      model: modelName
    }));
  };

  const handleWhisperSelect = (modelName: string) => {
    setTranscriptModelConfig(prev => ({
      ...prev,
      provider: 'localWhisper',
      model: modelName
    }));
  };

  const handleBuiltInSelect = async (modelName: string) => {
    try {
      const updatedConfig = {
        ...modelConfig,
        provider: 'builtin-ai' as const,
        model: modelName
      };
      await invoke('api_save_model_config', {
        provider: updatedConfig.provider,
        model: updatedConfig.model,
        whisperModel: updatedConfig.whisperModel,
        apiKey: updatedConfig.apiKey,
        ollamaEndpoint: updatedConfig.ollamaEndpoint
      });
      setModelConfig(updatedConfig);

      const { emit } = await import('@tauri-apps/api/event');
      await emit('model-config-updated', updatedConfig);

      toast.success('Active summary model updated', {
        description: `Now using ${modelName} for local intelligence`,
      });
    } catch (err) {
      console.error('Failed to save summary model selection:', err);
      toast.error('Failed to update active summary model');
    }
  };

  const isLocalTranscription =
    transcriptModelConfig.provider === 'parakeet' ||
    transcriptModelConfig.provider === 'localWhisper';

  const activeTranscriptionLabel =
    transcriptModelConfig.provider === 'parakeet'
      ? getModelDisplayName(transcriptModelConfig.model)
      : transcriptModelConfig.provider === 'localWhisper'
      ? `Whisper (${transcriptModelConfig.model || 'Not selected'})`
      : `${transcriptModelConfig.provider} (${transcriptModelConfig.model || 'Not selected'})`;

  const isLocalSummary =
    modelConfig.provider === 'builtin-ai' || modelConfig.provider === 'ollama';

  const activeSummaryLabel =
    modelConfig.provider === 'builtin-ai'
      ? `Built-in AI (${modelConfig.model || 'Not selected'})`
      : `${modelConfig.provider} (${modelConfig.model || 'Not selected'})`;

  return (
    <div className="space-y-6">
      {/* Title & Introduction */}
      <div>
        <h3 className="text-section-title text-foreground mb-2 flex items-center gap-2">
          <Cpu className="w-5 h-5 text-primary" aria-hidden="true" />
          Model Library
        </h3>
        <p className="text-sm text-muted-foreground">
          Download, manage, and select local AI models for speech-to-text transcription and meeting summaries.
        </p>
      </div>

      {/* Educational Banner: Why on-device & why download */}
      <div className="p-4 rounded-lg border border-primary/20 bg-primary/5 space-y-1.5">
        <div className="flex items-center gap-2 font-medium text-sm text-primary">
          <ShieldCheck className="w-4 h-4 shrink-0 text-primary" aria-hidden="true" />
          Why models download on demand
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Local AI models are not bundled inside the desktop installer because model weights are large and hardware needs vary.
          Download only the models you need — each model requires disk space and memory while running, and once installed works completely offline on your device.
        </p>
      </div>

      {/* Active Model Status Summary Bar */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Active Transcription */}
        <div className="p-4 rounded-lg border border-border bg-surface shadow-sm flex items-start gap-3">
          <div className="p-2 rounded-md bg-primary/10 text-primary shrink-0">
            <Mic className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-muted-foreground">Selected Transcription Model</div>
            <div className="text-sm font-semibold text-foreground truncate mt-0.5">
              {activeTranscriptionLabel}
            </div>
            <div className={`flex items-center gap-1.5 text-xs mt-1 ${isLocalTranscription ? 'text-success' : 'text-muted-foreground'}`}>
              {isLocalTranscription ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Local Speech-to-Text</span>
                </>
              ) : (
                <>
                  <Cloud className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>External Provider</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Active Summary */}
        <div className="p-4 rounded-lg border border-border bg-surface shadow-sm flex items-start gap-3">
          <div className="p-2 rounded-md bg-primary/10 text-primary shrink-0">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-muted-foreground">Selected Summary Model</div>
            <div className="text-sm font-semibold text-foreground truncate mt-0.5">
              {activeSummaryLabel}
            </div>
            <div className={`flex items-center gap-1.5 text-xs mt-1 ${isLocalSummary ? 'text-success' : 'text-muted-foreground'}`}>
              <HardDrive className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {modelConfig.provider === 'builtin-ai'
                  ? 'Built-in Offline Engine'
                  : modelConfig.provider === 'ollama'
                  ? 'Local Ollama Server'
                  : 'External Provider'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Category Segmented Controls */}
      <div className="border-b border-border flex gap-6 pt-2" role="tablist" aria-label="Model categories">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'transcription'}
          onClick={() => setActiveTab('transcription')}
          className={`pb-3 text-sm font-medium transition-colors border-b-2 flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-t-sm ${
            activeTab === 'transcription'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Mic className="w-4 h-4" aria-hidden="true" />
          Transcription Models (Speech-to-Text)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'summary'}
          onClick={() => setActiveTab('summary')}
          className={`pb-3 text-sm font-medium transition-colors border-b-2 flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-t-sm ${
            activeTab === 'summary'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          Summary Models (Meeting Intelligence)
        </button>
      </div>

      {/* Tab 1: Transcription Models */}
      {activeTab === 'transcription' && (
        <div className="space-y-6" role="tabpanel">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-foreground">Speech-to-Text Engines</h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Converts meeting audio into transcripts. Choose Parakeet for real-time speed or Whisper for broad multilingual coverage.
              </p>
            </div>

            {/* Model Family Selector */}
            <div className="inline-flex p-1 rounded-lg bg-muted border border-border shrink-0">
              <button
                type="button"
                aria-pressed={transcriptionFamily === 'parakeet'}
                onClick={() => setTranscriptionFamily('parakeet')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  transcriptionFamily === 'parakeet'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Parakeet (Recommended)
              </button>
              <button
                type="button"
                aria-pressed={transcriptionFamily === 'whisper'}
                onClick={() => setTranscriptionFamily('whisper')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  transcriptionFamily === 'whisper'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Whisper (Multilingual)
              </button>
            </div>
          </div>

          {/* Engine Content */}
          {transcriptionFamily === 'parakeet' ? (
            <div className="border border-border rounded-lg p-5 bg-surface shadow-sm space-y-4">
              <div className="border-b border-border pb-3">
                <h5 className="text-sm font-semibold text-foreground">NVIDIA NeMo Parakeet (ONNX)</h5>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Fast real-time transcription optimized for English and European languages.
                </p>
              </div>
              <ParakeetModelManager
                selectedModel={transcriptModelConfig.provider === 'parakeet' ? transcriptModelConfig.model : undefined}
                onModelSelect={handleParakeetSelect}
                autoSave={true}
              />
            </div>
          ) : (
            <div className="border border-border rounded-lg p-5 bg-surface shadow-sm space-y-4">
              <div className="border-b border-border pb-3">
                <h5 className="text-sm font-semibold text-foreground">OpenAI Whisper (GGML)</h5>
                <p className="text-xs text-muted-foreground mt-0.5">
                  High-accuracy speech recognition supporting 99+ languages.
                </p>
              </div>
              <WhisperModelManager
                selectedModel={transcriptModelConfig.provider === 'localWhisper' ? transcriptModelConfig.model : undefined}
                onModelSelect={handleWhisperSelect}
                autoSave={true}
              />
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Summary Models */}
      {activeTab === 'summary' && (
        <div className="space-y-6" role="tabpanel">
          <div>
            <h4 className="text-sm font-semibold text-foreground">Built-in Offline Intelligence</h4>
            <p className="text-xs text-muted-foreground mt-0.5">
              Local language models that generate meeting summaries, decisions, action items, and daily briefs entirely on your device.
            </p>
          </div>

          <div className="border border-border rounded-lg p-5 bg-surface shadow-sm">
            <BuiltInModelManager
              selectedModel={modelConfig.provider === 'builtin-ai' ? modelConfig.model : ''}
              onModelSelect={handleBuiltInSelect}
              layout="inline"
            />
          </div>
        </div>
      )}
    </div>
  );
}
