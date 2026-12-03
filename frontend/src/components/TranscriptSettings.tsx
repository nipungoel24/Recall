import { useState, useEffect, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Input } from './ui/input';
import { Button } from './ui/button';
import { Label } from './ui/label';
import { Eye, EyeOff, Lock, Unlock, CheckCircle2, Download, Loader2, ArrowRight } from 'lucide-react';
import { ModelManager } from './WhisperModelManager';
import { ParakeetModelManager } from './ParakeetModelManager';
import { ParakeetAPI, ParakeetModelInfo, getModelDisplayName } from '@/lib/parakeet';
import { WhisperAPI, ModelInfo as WhisperModelInfo } from '@/lib/whisper';
import { toast } from 'sonner';

export interface TranscriptModelProps {
    provider: 'localWhisper' | 'parakeet' | 'deepgram' | 'elevenLabs' | 'groq' | 'openai';
    model: string;
    apiKey?: string | null;
}

export interface TranscriptSettingsProps {
    transcriptModelConfig: TranscriptModelProps;
    setTranscriptModelConfig: (config: TranscriptModelProps) => void;
    onModelSelect?: () => void;
    onNavigateToModels?: () => void;
}

type CompactModelEntry = {
    name: string;
    label: string;
    status: 'available' | 'downloading' | 'missing';
    progress?: number;
};

export function TranscriptSettings({ transcriptModelConfig, setTranscriptModelConfig, onModelSelect, onNavigateToModels }: TranscriptSettingsProps) {
    const [apiKey, setApiKey] = useState<string | null>(transcriptModelConfig.apiKey || null);
    const [showApiKey, setShowApiKey] = useState<boolean>(false);
    const [isApiKeyLocked, setIsApiKeyLocked] = useState<boolean>(true);
    const [isLockButtonVibrating, setIsLockButtonVibrating] = useState<boolean>(false);
    const [uiProvider, setUiProvider] = useState<TranscriptModelProps['provider']>(transcriptModelConfig.provider);
    const [compactModels, setCompactModels] = useState<CompactModelEntry[]>([]);
    const [loadingCompactModels, setLoadingCompactModels] = useState<boolean>(false);

    // Sync uiProvider when backend config changes (e.g., after model selection or initial load)
    useEffect(() => {
        setUiProvider(transcriptModelConfig.provider);
    }, [transcriptModelConfig.provider]);

    useEffect(() => {
        if (transcriptModelConfig.provider === 'localWhisper' || transcriptModelConfig.provider === 'parakeet') {
            setApiKey(null);
        }
    }, [transcriptModelConfig.provider]);

    // When rendered inside Settings (with a canonical Model Library tab), fetch compact model status
    const loadCompactLocalModels = useCallback(async (provider: 'parakeet' | 'localWhisper') => {
        setLoadingCompactModels(true);
        try {
            if (provider === 'parakeet') {
                await ParakeetAPI.init();
                const list: ParakeetModelInfo[] = await ParakeetAPI.getAvailableModels();
                setCompactModels(
                    list.map((m) => ({
                        name: m.name,
                        label: getModelDisplayName(m.name),
                        status:
                            m.status === 'Available'
                                ? 'available'
                                : typeof m.status === 'object' && 'Downloading' in m.status
                                ? 'downloading'
                                : 'missing',
                        progress:
                            typeof m.status === 'object' && 'Downloading' in m.status
                                ? m.status.Downloading
                                : undefined,
                    }))
                );
            } else {
                await WhisperAPI.init();
                const list: WhisperModelInfo[] = await WhisperAPI.getAvailableModels();
                setCompactModels(
                    list.map((m) => ({
                        name: m.name,
                        label: m.name,
                        status:
                            m.status === 'Available'
                                ? 'available'
                                : typeof m.status === 'object' && 'Downloading' in m.status
                                ? 'downloading'
                                : 'missing',
                        progress:
                            typeof m.status === 'object' && 'Downloading' in m.status
                                ? m.status.Downloading
                                : undefined,
                    }))
                );
            }
        } catch (err) {
            console.error('Failed to load transcription models:', err);
            setCompactModels([]);
        } finally {
            setLoadingCompactModels(false);
        }
    }, []);

    useEffect(() => {
        if (!onNavigateToModels) return;
        if (uiProvider === 'parakeet' || uiProvider === 'localWhisper') {
            loadCompactLocalModels(uiProvider);
        }
    }, [onNavigateToModels, uiProvider, loadCompactLocalModels]);

    const fetchApiKey = async (provider: string) => {
        try {
            const data = await invoke('api_get_transcript_api_key', { provider }) as string;
            setApiKey(data || '');
        } catch (err) {
            console.error('Error fetching API key:', err);
            setApiKey(null);
        }
    };

    const modelOptions = {
        localWhisper: [],
        parakeet: [],
        deepgram: ['nova-2-phonecall'],
        elevenLabs: ['eleven_multilingual_v2'],
        groq: ['llama-3.3-70b-versatile'],
        openai: ['gpt-4o'],
    };

    const requiresApiKey =
        transcriptModelConfig.provider === 'deepgram' ||
        transcriptModelConfig.provider === 'elevenLabs' ||
        transcriptModelConfig.provider === 'openai' ||
        transcriptModelConfig.provider === 'groq';

    const handleInputClick = () => {
        if (isApiKeyLocked) {
            setIsLockButtonVibrating(true);
            setTimeout(() => setIsLockButtonVibrating(false), 500);
        }
    };

    const handleWhisperModelSelect = (modelName: string) => {
        setTranscriptModelConfig({
            ...transcriptModelConfig,
            provider: 'localWhisper',
            model: modelName
        });
        if (onModelSelect) {
            onModelSelect();
        }
    };

    const handleParakeetModelSelect = (modelName: string) => {
        setTranscriptModelConfig({
            ...transcriptModelConfig,
            provider: 'parakeet',
            model: modelName
        });
        if (onModelSelect) {
            onModelSelect();
        }
    };

    const handleCompactLocalModelChange = async (provider: 'parakeet' | 'localWhisper', modelName: string) => {
        try {
            await invoke('api_save_transcript_config', {
                provider,
                model: modelName,
                apiKey: null,
            });
            setTranscriptModelConfig({
                ...transcriptModelConfig,
                provider,
                model: modelName,
                apiKey: null,
            });
            const displayName = provider === 'parakeet' ? getModelDisplayName(modelName) : `Whisper (${modelName})`;
            toast.success(`Active transcription model updated`, {
                description: displayName,
            });
        } catch (err) {
            console.error('Failed to save transcription model:', err);
            toast.error('Failed to save transcription model');
        }
    };

    const installedCompactModels = compactModels.filter((m) => m.status === 'available');
    const selectedIsCurrentProvider = transcriptModelConfig.provider === uiProvider;
    const selectedEntry = selectedIsCurrentProvider
        ? compactModels.find((m) => m.name === transcriptModelConfig.model)
        : undefined;
    const selectedLabel =
        uiProvider === 'parakeet' && selectedIsCurrentProvider && transcriptModelConfig.model
            ? getModelDisplayName(transcriptModelConfig.model)
            : selectedIsCurrentProvider && transcriptModelConfig.model
            ? transcriptModelConfig.model
            : null;

    return (
        <div className={onNavigateToModels ? 'bg-surface rounded-lg border border-border p-6 shadow-sm space-y-5' : 'space-y-4 pb-6'}>
            {onNavigateToModels && (
                <div>
                    <h3 className="text-section-title text-foreground mb-1">Transcription Configuration</h3>
                    <p className="text-sm text-muted-foreground">
                        Choose the speech-to-text engine and active model used during live and imported recordings.
                    </p>
                </div>
            )}

            <div className="space-y-4">
                <div>
                    <Label className="block text-sm font-medium text-foreground mb-1.5">
                        Transcription Engine
                    </Label>
                    <div className="flex flex-col sm:flex-row gap-2">
                        <Select
                            value={uiProvider}
                            onValueChange={(value) => {
                                const provider = value as TranscriptModelProps['provider'];
                                setUiProvider(provider);
                                if (provider !== 'localWhisper' && provider !== 'parakeet') {
                                    fetchApiKey(provider);
                                }
                            }}
                        >
                            <SelectTrigger className='focus:ring-1 focus:ring-primary focus-visible:border-ring'>
                                <SelectValue placeholder="Select provider" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="parakeet">Parakeet (Recommended — Real-time Local)</SelectItem>
                                <SelectItem value="localWhisper">Local Whisper (Multilingual Offline)</SelectItem>
                            </SelectContent>
                        </Select>

                        {uiProvider !== 'localWhisper' && uiProvider !== 'parakeet' && (
                            <Select
                                value={transcriptModelConfig.model}
                                onValueChange={(value) => {
                                    const model = value as TranscriptModelProps['model'];
                                    setTranscriptModelConfig({ ...transcriptModelConfig, provider: uiProvider, model });
                                }}
                            >
                                <SelectTrigger className='focus:ring-1 focus:ring-primary focus-visible:border-ring'>
                                    <SelectValue placeholder="Select model" />
                                </SelectTrigger>
                                <SelectContent>
                                    {modelOptions[uiProvider].map((model) => (
                                        <SelectItem key={model} value={model}>{model}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                    </div>
                </div>

                {/* Compact Active-Model Selector when canonical Model Library is available */}
                {onNavigateToModels && (uiProvider === 'parakeet' || uiProvider === 'localWhisper') && (
                    <div className="rounded-lg border border-border bg-card p-4 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                            <div className="min-w-0">
                                <div className="text-xs font-medium text-muted-foreground">Active Model</div>
                                <div className="text-sm font-semibold text-foreground truncate mt-0.5">
                                    {selectedLabel || 'No model selected for this engine'}
                                </div>
                            </div>
                            <div className="shrink-0">
                                {loadingCompactModels ? (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-muted text-muted-foreground">
                                        <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                                        Checking...
                                    </span>
                                ) : selectedEntry?.status === 'available' ? (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-success/10 text-success border border-success/20">
                                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                        Installed & Ready
                                    </span>
                                ) : selectedEntry?.status === 'downloading' ? (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-primary/10 text-primary border border-primary/20">
                                        <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                                        Downloading ({Math.round(selectedEntry.progress ?? 0)}%)
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-warning/10 text-warning border border-warning/30">
                                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                        Download Required
                                    </span>
                                )}
                            </div>
                        </div>

                        {installedCompactModels.length > 0 ? (
                            <div className="space-y-1.5">
                                <Label className="text-xs font-medium text-muted-foreground">
                                    Switch Installed {uiProvider === 'parakeet' ? 'Parakeet' : 'Whisper'} Model
                                </Label>
                                <Select
                                    value={
                                        selectedEntry?.status === 'available'
                                            ? transcriptModelConfig.model
                                            : ''
                                    }
                                    onValueChange={(value) => handleCompactLocalModelChange(uiProvider, value)}
                                >
                                    <SelectTrigger className="focus:ring-1 focus:ring-primary focus-visible:border-ring">
                                        <SelectValue placeholder="Choose an installed model" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {installedCompactModels.map((m) => (
                                            <SelectItem key={m.name} value={m.name}>
                                                {m.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        ) : !loadingCompactModels ? (
                            <p className="text-xs text-muted-foreground">
                                No {uiProvider === 'parakeet' ? 'Parakeet' : 'Whisper'} models are downloaded yet. Open the Model Library to download a local speech-to-text model.
                            </p>
                        ) : null}

                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-3 border-t border-border">
                            <span className="text-xs text-muted-foreground">
                                Download, cancel, or delete transcription models in one place.
                            </span>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={onNavigateToModels}
                                className="shrink-0"
                            >
                                Manage Models
                                <ArrowRight className="w-3.5 h-3.5 ml-1.5" aria-hidden="true" />
                            </Button>
                        </div>
                    </div>
                )}

                {/* Dialog / onboarding fallback when Model Library tab is not mounted */}
                {!onNavigateToModels && uiProvider === 'localWhisper' && (
                    <div className="mt-6">
                        <ModelManager
                            selectedModel={transcriptModelConfig.provider === 'localWhisper' ? transcriptModelConfig.model : undefined}
                            onModelSelect={handleWhisperModelSelect}
                            autoSave={true}
                        />
                    </div>
                )}

                {!onNavigateToModels && uiProvider === 'parakeet' && (
                    <div className="mt-6">
                        <ParakeetModelManager
                            selectedModel={transcriptModelConfig.provider === 'parakeet' ? transcriptModelConfig.model : undefined}
                            onModelSelect={handleParakeetModelSelect}
                            autoSave={true}
                        />
                    </div>
                )}

                {requiresApiKey && (
                    <div>
                        <Label className="block text-sm font-medium text-foreground mb-1">
                            API Key
                        </Label>
                        <div className="relative">
                            <Input
                                type={showApiKey ? "text" : "password"}
                                className={`pr-24 focus:ring-1 focus:ring-primary focus-visible:border-ring ${isApiKeyLocked ? 'bg-muted cursor-not-allowed' : ''}`}
                                value={apiKey || ''}
                                onChange={(e) => setApiKey(e.target.value)}
                                disabled={isApiKeyLocked}
                                onClick={handleInputClick}
                                placeholder="Enter your API key"
                            />
                            {isApiKeyLocked && (
                                <div
                                    onClick={handleInputClick}
                                    className="absolute inset-0 flex items-center justify-center bg-muted bg-opacity-50 rounded-md cursor-not-allowed"
                                />
                            )}
                            <div className="absolute inset-y-0 right-0 pr-1 flex items-center">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => setIsApiKeyLocked(!isApiKeyLocked)}
                                    className={`transition-colors duration-200 ${isLockButtonVibrating ? 'animate-vibrate text-destructive' : ''}`}
                                    aria-label={isApiKeyLocked ? 'Unlock API key' : 'Lock API key'}
                                    title={isApiKeyLocked ? "Unlock to edit" : "Lock to prevent editing"}
                                >
                                    {isApiKeyLocked ? <Lock className="h-4 w-4" aria-hidden="true" /> : <Unlock className="h-4 w-4" aria-hidden="true" />}
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => setShowApiKey(!showApiKey)}
                                    aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                                    title={showApiKey ? 'Hide API key' : 'Show API key'}
                                >
                                    {showApiKey ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                                </Button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
