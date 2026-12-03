"use client"

import { useEffect, useState } from "react"
import { Switch } from "./ui/switch"
import { Button } from "./ui/button"
import { FolderOpen } from "lucide-react"
import { invoke } from "@tauri-apps/api/core"
import { useConfig, NotificationSettings } from "@/contexts/ConfigContext"
import { useTheme } from "@/contexts/ThemeContext"

export function PreferenceSettings() {
  const {
    notificationSettings,
    storageLocations,
    isLoadingPreferences,
    loadPreferences,
    updateNotificationSettings
  } = useConfig();

  const { theme, setTheme } = useTheme();

  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean | null>(null);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [previousNotificationsEnabled, setPreviousNotificationsEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    loadPreferences();
  }, [loadPreferences]);

  useEffect(() => {
    if (notificationSettings) {
      const enabled =
        notificationSettings.notification_preferences.show_recording_started &&
        notificationSettings.notification_preferences.show_recording_stopped;
      setNotificationsEnabled(enabled);
      if (isInitialLoad) {
        setPreviousNotificationsEnabled(enabled);
        setIsInitialLoad(false);
      }
    } else if (!isLoadingPreferences) {
      setNotificationsEnabled(true);
      if (isInitialLoad) {
        setPreviousNotificationsEnabled(true);
        setIsInitialLoad(false);
      }
    }
  }, [notificationSettings, isLoadingPreferences, isInitialLoad])

  useEffect(() => {
    if (isInitialLoad || notificationsEnabled === null || notificationsEnabled === previousNotificationsEnabled) return;
    if (!notificationSettings) return;

    const handleUpdateNotificationSettings = async () => {
      try {
        const updatedSettings: NotificationSettings = {
          ...notificationSettings,
          notification_preferences: {
            ...notificationSettings.notification_preferences,
            show_recording_started: notificationsEnabled,
            show_recording_stopped: notificationsEnabled,
          }
        };
        await updateNotificationSettings(updatedSettings);
        setPreviousNotificationsEnabled(notificationsEnabled);
      } catch (error) {
        console.error('Failed to update notification settings:', error);
      }
    };

    handleUpdateNotificationSettings();
  }, [notificationsEnabled, notificationSettings, isInitialLoad, previousNotificationsEnabled, updateNotificationSettings])

  const handleOpenFolder = async (folderType: 'database' | 'models' | 'recordings') => {
    try {
      switch (folderType) {
        case 'database':
          await invoke('open_database_folder');
          break;
        case 'models':
          await invoke('open_models_folder');
          break;
        case 'recordings':
          await invoke('open_recordings_folder');
          break;
      }
    } catch (error) {
      console.error(`Failed to open ${folderType} folder:`, error);
    }
  };

  if (isLoadingPreferences && !notificationSettings && !storageLocations) {
    return <div className="max-w-2xl mx-auto p-6">Loading Preferences...</div>
  }

  if (notificationsEnabled === null && !isLoadingPreferences) {
    return <div className="max-w-2xl mx-auto p-6">Loading Preferences...</div>
  }

  const notificationsEnabledValue = notificationsEnabled ?? false;

  const themeOptions = [
    { value: 'system' as const, label: 'System', description: 'Follow OS setting' },
    { value: 'light' as const, label: 'Light', description: 'Always light' },
    { value: 'dark' as const, label: 'Dark', description: 'Always dark' },
  ];

  return (
    <div className="space-y-6">
      {/* Appearance Section */}
      <div className="bg-surface rounded-lg border border-border p-6 shadow-sm">
        <h3 className="text-section-title text-foreground mb-1">Appearance</h3>
        <p className="text-sm text-muted-foreground mb-4">
          Choose how Recall looks on your desktop.
        </p>
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-muted border border-border">
          {themeOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={theme === opt.value}
              onClick={() => setTheme(opt.value)}
              className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                theme === opt.value
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              title={opt.description}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Notifications Section */}
      <div className="bg-surface rounded-lg border border-border p-6 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 id="prefs-notifications-heading" className="text-section-title text-foreground mb-1">Notifications</h3>
            <p className="text-sm text-muted-foreground">Enable or disable notifications when a recording starts or stops.</p>
          </div>
          <Switch
            id="prefs-notifications"
            aria-labelledby="prefs-notifications-heading"
            checked={notificationsEnabledValue}
            onCheckedChange={setNotificationsEnabled}
          />
        </div>
      </div>

      {/* Data Storage Locations Section */}
      <div className="bg-surface rounded-lg border border-border p-6 shadow-sm">
        <h3 className="text-section-title text-foreground mb-1">Data Storage Locations</h3>
        <p className="text-sm text-muted-foreground mb-4">
          View and access where Recall stores your local meeting data.
        </p>

        <div className="space-y-4">
          <div className="p-4 border border-border rounded-lg bg-card space-y-3">
            <div className="text-sm font-medium text-foreground">Meeting Recordings</div>
            <div className="text-xs font-mono bg-muted/50 px-3 py-2.5 rounded-md border border-border text-foreground break-all select-all">
              {storageLocations?.recordings || 'Loading...'}
            </div>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleOpenFolder('recordings')}
              >
                <FolderOpen className="w-4 h-4 mr-2" aria-hidden="true" />
                Open Folder
              </Button>
            </div>
          </div>
        </div>

        <div className="mt-4 p-3 bg-primary/5 rounded-md border border-primary/20">
          <p className="text-xs text-muted-foreground">
            <strong className="text-foreground">Note:</strong> Your meeting database and downloaded local AI models are stored in Recall&apos;s isolated application data directory.
          </p>
        </div>
      </div>
    </div>
  )
}
