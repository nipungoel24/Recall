import React, { useState, useEffect } from 'react';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { FolderOpen } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { DeviceSelection, SelectedDevices } from '@/components/DeviceSelection';
import { toast } from 'sonner';

export interface RecordingPreferences {
  save_folder: string;
  auto_save: boolean;
  file_format: string;
  preferred_mic_device: string | null;
  preferred_system_device: string | null;
}

interface RecordingSettingsProps {
  onSave?: (preferences: RecordingPreferences) => void;
}

export function RecordingSettings({ onSave }: RecordingSettingsProps) {
  const [preferences, setPreferences] = useState<RecordingPreferences>({
    save_folder: '',
    auto_save: true,
    file_format: 'mp4',
    preferred_mic_device: null,
    preferred_system_device: null
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showRecordingNotification, setShowRecordingNotification] = useState(true);

  // Load recording preferences on component mount
  useEffect(() => {
    const loadPreferences = async () => {
      try {
        const prefs = await invoke<RecordingPreferences>('get_recording_preferences');
        setPreferences(prefs);
      } catch (error) {
        console.error('Failed to load recording preferences:', error);
        // If loading fails, get default folder path
        try {
          const defaultPath = await invoke<string>('get_default_recordings_folder_path');
          setPreferences(prev => ({ ...prev, save_folder: defaultPath }));
        } catch (defaultError) {
          console.error('Failed to get default folder path:', defaultError);
        }
      } finally {
        setLoading(false);
      }
    };

    loadPreferences();
  }, []);

  // Load recording notification preference
  useEffect(() => {
    const loadNotificationPref = async () => {
      try {
        const { Store } = await import('@tauri-apps/plugin-store');
        const store = await Store.load('preferences.json');
        const show = await store.get<boolean>('show_recording_notification') ?? true;
        setShowRecordingNotification(show);
      } catch (error) {
        console.error('Failed to load notification preference:', error);
      }
    };
    loadNotificationPref();
  }, []);

  const handleAutoSaveToggle = async (enabled: boolean) => {
    const newPreferences = { ...preferences, auto_save: enabled };
    setPreferences(newPreferences);
    await savePreferences(newPreferences, {
      title: enabled ? 'Audio recording saving enabled' : 'Audio recording saving disabled',
    });
  };

  const handleDeviceChange = async (devices: SelectedDevices) => {
    const newPreferences = {
      ...preferences,
      preferred_mic_device: devices.micDevice,
      preferred_system_device: devices.systemDevice
    };
    setPreferences(newPreferences);
    const micDevice = newPreferences.preferred_mic_device || 'Default';
    const systemDevice = newPreferences.preferred_system_device || 'Default';
    await savePreferences(newPreferences, {
      title: 'Device preferences saved',
      description: `Microphone: ${micDevice}, System Audio: ${systemDevice}`,
    });
  };

  const handleOpenFolder = async () => {
    try {
      await invoke('open_recordings_folder');
    } catch (error) {
      console.error('Failed to open recordings folder:', error);
    }
  };

  const handleSelectFolder = async () => {
    try {
      const selected = await invoke<string | null>('select_recording_folder');
      if (selected && selected.trim() !== '') {
        const newPreferences = { ...preferences, save_folder: selected };
        setPreferences(newPreferences);
        await savePreferences(newPreferences, {
          title: 'Recordings folder updated',
          description: selected,
        });
      }
    } catch (error) {
      console.error('Failed to select recordings folder:', error);
      toast.error('Failed to select folder');
    }
  };

  const handleNotificationToggle = async (enabled: boolean) => {
    try {
      setShowRecordingNotification(enabled);
      const { Store } = await import('@tauri-apps/plugin-store');
      const store = await Store.load('preferences.json');
      await store.set('show_recording_notification', enabled);
      await store.save();
      toast.success('Preference saved');
    } catch (error) {
      console.error('Failed to save notification preference:', error);
      toast.error('Failed to save preference');
    }
  };

  const savePreferences = async (
    prefs: RecordingPreferences,
    toastMessage?: { title: string; description?: string }
  ) => {
    setSaving(true);
    try {
      await invoke('set_recording_preferences', { preferences: prefs });
      onSave?.(prefs);

      if (toastMessage) {
        toast.success(toastMessage.title, toastMessage.description ? { description: toastMessage.description } : undefined);
      } else {
        toast.success('Recording preferences saved');
      }
    } catch (error) {
      console.error('Failed to save recording preferences:', error);
      toast.error('Failed to save recording preferences', {
        description: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="animate-pulse motion-reduce:animate-none">
        <div className="h-4 bg-muted rounded w-1/4 mb-4"></div>
        <div className="h-8 bg-muted rounded mb-4"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-surface rounded-lg border border-border p-6 shadow-sm space-y-5">
        <div>
          <h3 className="text-section-title text-foreground mb-1">Recording Settings</h3>
          <p className="text-sm text-muted-foreground">
            Configure how your audio recordings are saved during meetings.
          </p>
        </div>

        {/* Auto Save Toggle */}
        <div className="flex items-center justify-between gap-4 p-4 border border-border rounded-lg bg-card">
          <div className="flex-1">
            <div id="recording-auto-save-label" className="text-sm font-medium text-foreground">Save Audio Recordings</div>
            <div className="text-xs text-muted-foreground mt-0.5">
              Automatically save audio files when recording stops.
            </div>
          </div>
          <Switch
            id="recording-auto-save"
            aria-labelledby="recording-auto-save-label"
            checked={preferences.auto_save}
            onCheckedChange={handleAutoSaveToggle}
            disabled={saving}
          />
        </div>

        {/* Folder Location - Only shown when auto_save is enabled */}
        {preferences.auto_save && (
          <div className="space-y-4">
            <div className="p-4 border border-border rounded-lg bg-card space-y-3">
              <div>
                <div className="text-sm font-medium text-foreground">Save Location</div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  New meeting recordings are saved to this folder. Existing recordings and database records remain safe at their original paths.
                </p>
              </div>
              <div className="text-xs font-mono bg-muted/50 px-3 py-2.5 rounded-md border border-border text-foreground break-all select-all">
                {preferences.save_folder || 'Default folder'}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  onClick={handleSelectFolder}
                  disabled={saving}
                >
                  <FolderOpen className="w-4 h-4 mr-2" aria-hidden="true" />
                  Change Folder...
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleOpenFolder}
                >
                  <FolderOpen className="w-4 h-4 mr-2" aria-hidden="true" />
                  Open Folder
                </Button>
              </div>
            </div>

            <div className="p-4 border border-primary/20 rounded-lg bg-primary/5">
              <div className="text-sm text-primary">
                <strong>File Format:</strong> {preferences.file_format.toUpperCase()} files
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                Recordings are saved with timestamp: recording_YYYYMMDD_HHMMSS.{preferences.file_format}
              </div>
            </div>
          </div>
        )}

        {/* Info when auto_save is disabled */}
        {!preferences.auto_save && (
          <div className="p-4 border border-warning/30 rounded-lg bg-warning/10">
            <div className="text-sm text-warning">
              Audio recording is disabled. Enable &quot;Save Audio Recordings&quot; to automatically save your meeting audio.
            </div>
          </div>
        )}

        {/* Recording Notification Toggle */}
        <div className="flex items-center justify-between gap-4 p-4 border border-border rounded-lg bg-card">
          <div className="flex-1">
            <div id="recording-notification-label" className="text-sm font-medium text-foreground">Recording Start Notification</div>
            <div className="text-xs text-muted-foreground mt-0.5">
              Show a reminder to inform participants when recording starts.
            </div>
          </div>
          <Switch
            id="recording-notification"
            aria-labelledby="recording-notification-label"
            checked={showRecordingNotification}
            onCheckedChange={handleNotificationToggle}
          />
        </div>
      </div>

      {/* Device Preferences */}
      <div className="bg-surface rounded-lg border border-border p-6 shadow-sm space-y-4">
        <div>
          <h4 className="text-base font-semibold text-foreground mb-1">Default Audio Devices</h4>
          <p className="text-sm text-muted-foreground">
            Set your preferred microphone and system audio devices for recording. These will be automatically selected when starting new recordings.
          </p>
        </div>

        <div className="border border-border rounded-lg p-4 bg-card">
          <DeviceSelection
            selectedDevices={{
              micDevice: preferences.preferred_mic_device,
              systemDevice: preferences.preferred_system_device
            }}
            onDeviceChange={handleDeviceChange}
            disabled={saving}
          />
        </div>
      </div>
    </div>
  );
}