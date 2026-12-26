'use client';

import { invoke } from '@tauri-apps/api/core';

export const ATTACHMENT_SCHEME = 'recall-attachment://';
export const FOLDER_SCHEME = 'recall-folder://';

export interface SavedNoteAttachment {
  attachmentRef: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

export interface ReadNoteAttachment {
  dataBase64: string;
  mimeType: string;
  filename: string;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });
}

function base64ToUint8Array(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export interface PickedNoteFolder {
  attachmentRef: string;
  name: string;
}

// In-memory blob URL cache keyed by `recall-attachment://...` so image/audio/video
// previews resolve instantaneously across re-renders without repeated IPC reads.
const blobUrlCache = new Map<string, string>();
const inFlightReads = new Map<string, Promise<string>>();

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function isLocalAttachmentRef(url: string | null | undefined): boolean {
  if (!url) return false;
  return url.startsWith(ATTACHMENT_SCHEME) || url.startsWith(FOLDER_SCHEME);
}

export function classifyBlockTypeForFile(file: File): 'image' | 'audio' | 'video' | 'file' {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'].includes(ext)) return 'image';
  if (['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus', 'weba'].includes(ext)) return 'audio';
  if (['mp4', 'm4v', 'webm', 'mov', 'mkv', 'avi'].includes(ext)) return 'video';
  return 'file';
}

/**
 * Persist a File selected via the OS file picker (or dropped/pasted into BlockNote)
 * into Recall's confined `note-attachments` directory, returning a portable
 * `recall-attachment://` reference that survives restarts.
 */
export async function uploadNoteFile(file: File, meetingId?: string): Promise<string> {
  if (!isTauriRuntime()) {
    return URL.createObjectURL(file);
  }

  const dataBase64 = await fileToBase64(file);

  const saved = await invoke<SavedNoteAttachment>('api_save_note_attachment', {
    meetingId: meetingId ?? null,
    filename: file.name || 'attachment.bin',
    dataBase64,
  });

  // Prime the in-memory blob cache immediately so previews/players appear with zero lag
  const instantBlobUrl = URL.createObjectURL(file);
  blobUrlCache.set(saved.attachmentRef, instantBlobUrl);

  return saved.attachmentRef;
}

/**
 * Resolve `recall-attachment://` references to local `blob:` URLs so BlockNote's
 * native image viewer, `<audio controls>`, and `<video controls>` play offline.
 */
export async function resolveNoteAttachmentUrl(url: string): Promise<string> {
  if (!url) return url;

  if (url.startsWith(FOLDER_SCHEME)) {
    return url;
  }

  if (!url.startsWith(ATTACHMENT_SCHEME)) {
    return url;
  }

  const cached = blobUrlCache.get(url);
  if (cached) return cached;

  const existing = inFlightReads.get(url);
  if (existing) return existing;

  const promise = (async () => {
    if (!isTauriRuntime()) return url;
    const data = await invoke<ReadNoteAttachment>('api_read_note_attachment', {
      attachmentRef: url,
    });
    const blob = new Blob([base64ToUint8Array(data.dataBase64)], {
      type: data.mimeType || 'application/octet-stream',
    });
    const blobUrl = URL.createObjectURL(blob);
    blobUrlCache.set(url, blobUrl);
    return blobUrl;
  })().finally(() => {
    inFlightReads.delete(url);
  });

  inFlightReads.set(url, promise);
  return promise;
}

/**
 * Open the native OS folder picker and return a safe `recall-folder://` bookmark.
 */
export async function pickNoteFolder(): Promise<PickedNoteFolder | null> {
  if (!isTauriRuntime()) return null;
  return invoke<PickedNoteFolder | null>('api_pick_note_folder');
}

/**
 * Open a saved attachment (`recall-attachment://`) or linked folder (`recall-folder://`)
 * in the system default viewer / file manager.
 */
export async function openNoteAttachment(attachmentRef: string): Promise<void> {
  if (!isTauriRuntime() || !isLocalAttachmentRef(attachmentRef)) return;
  await invoke('api_open_note_attachment', { attachmentRef });
}
