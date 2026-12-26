'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Minus, Square, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface WindowTitleBarProps {
  /** Render as a fixed transparent top strip (for onboarding/loading screens outside MainContent). */
  floating?: boolean;
  className?: string;
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * Integrated frameless window title bar.
 *
 * Replaces the separate OS chrome so the window controls blend directly into
 * Recall's Light and Dark surfaces without duplicating the sidebar's brand
 * header. Supports native drag via `data-tauri-drag-region`, double-click
 * maximize/restore, and semantic-token window controls.
 */
export function WindowTitleBar({ floating = false, className }: WindowTitleBarProps) {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    let unlisten: (() => void) | undefined;
    let active = true;

    (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const win = getCurrentWindow();
        const sync = async () => {
          try {
            const max = await win.isMaximized();
            if (active) setIsMaximized(max);
          } catch {}
        };
        await sync();
        unlisten = await win.onResized(() => {
          void sync();
        });
      } catch {}
    })();

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  const handleMinimize = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().minimize();
    } catch {}
  }, []);

  const handleToggleMaximize = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const win = getCurrentWindow();
      await win.toggleMaximize();
      setIsMaximized(await win.isMaximized());
    } catch {}
  }, []);

  const handleClose = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().close();
    } catch {}
  }, []);

  const handleDragMouseDown = useCallback(async (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !isTauriRuntime()) return;
    if (e.detail === 2) {
      await handleToggleMaximize();
      return;
    }
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().startDragging();
    } catch {}
  }, [handleToggleMaximize]);

  return (
    <div
      data-slot="window-titlebar"
      className={cn(
        'flex h-8 w-full flex-shrink-0 select-none items-stretch',
        floating ? 'fixed left-0 right-0 top-0 z-50 bg-transparent' : 'bg-background',
        className,
      )}
    >
      {/* Draggable strip — single click drags natively, double click maximizes/restores */}
      <div
        data-tauri-drag-region
        onMouseDown={handleDragMouseDown}
        className="h-full min-w-0 flex-1"
      />

      {/* Window controls */}
      <div className="flex h-full flex-shrink-0 items-stretch">
        <button
          type="button"
          onClick={handleMinimize}
          aria-label="Minimize window"
          title="Minimize"
          className="inline-flex h-full w-11 items-center justify-center text-muted-foreground transition-colors duration-150 motion-reduce:transition-none hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <Minus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={handleToggleMaximize}
          aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
          title={isMaximized ? 'Restore' : 'Maximize'}
          className="inline-flex h-full w-11 items-center justify-center text-muted-foreground transition-colors duration-150 motion-reduce:transition-none hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {isMaximized ? (
            <svg
              className="h-3 w-3"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.25"
              aria-hidden="true"
            >
              <rect x="1.5" y="3.5" width="7" height="7" rx="1" />
              <path d="M3.5 3.5V2.25A.75.75 0 0 1 4.25 1.5h5.5a.75.75 0 0 1 .75.75v5.5a.75.75 0 0 1-.75.75H8.5" />
            </svg>
          ) : (
            <Square className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={handleClose}
          aria-label="Close window"
          title="Close"
          className="inline-flex h-full w-11 items-center justify-center text-muted-foreground transition-colors duration-150 motion-reduce:transition-none hover:bg-destructive hover:text-destructive-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
