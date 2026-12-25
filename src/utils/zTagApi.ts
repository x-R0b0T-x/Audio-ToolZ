/**
 * API TypeScript dédiée à Z-Tag (LOT 4.2) — pont typé vers les commandes Tauri 2 (`src-tauri/src/tags.rs`).
 */

export interface ZTagCustomField {
  key: string;
  value: string;
}

export interface ZTagCoverData {
  mime: string;
  base64: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
}

export interface ZTagFields {
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  trackNumber: number | null;
  trackTotal: number | null;
  discNumber: number | null;
  discTotal: number | null;
  year: number | null;
  genre: string;
  composer: string;
  comment: string;
  lyrics: string;
  customFields: ZTagCustomField[];
}

export interface ZTagFileRecord {
  path: string;
  fileName: string;
  extension: string;
  formatLabel: string;
  writable: boolean;
  readOnlyFs: boolean;
  formatNote: string;
  tagTypes: string[];
  id3v2Version: number | null;
  durationSecs: number;
  sampleRate: number | null;
  channels: number | null;
  bitrateKbps: number | null;
  overallBitrateKbps: number | null;
  fields: ZTagFields;
  cover: ZTagCoverData | null;
  error: string | null;
}

export interface ZTagCoverAction {
  action: 'keep' | 'set' | 'remove';
  mime?: string | null;
  base64?: string | null;
}

export interface ZTagWriteRequestItem {
  path: string;
  fields: ZTagFields;
  coverAction: ZTagCoverAction;
  newFileName?: string | null;
}

export interface ZTagWriteItemResult {
  path: string;
  finalPath: string;
  ok: boolean;
  error: string | null;
  verified: boolean;
}

export interface ZTagWriteBatchResult {
  backupId: string | null;
  cancelled: boolean;
  rolledBackCount: number;
  results: ZTagWriteItemResult[];
}

export interface ZTagBackupSummary {
  backupId: string;
  createdAtEpochMs: number;
  fileCount: number;
  status: string;
}

export interface ZTagPendingRecovery {
  interruptedBatches: ZTagBackupSummary[];
  orphanTempFiles: string[];
}

type TauriInvoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

function getTauriInvoke(): TauriInvoke | null {
  const win = window as unknown as {
    __TAURI__?: { core?: { invoke?: TauriInvoke } };
    __TAURI_INTERNALS__?: { invoke?: TauriInvoke };
  };
  return win.__TAURI__?.core?.invoke ?? win.__TAURI_INTERNALS__?.invoke ?? null;
}

export function isZTagDesktopAvailable(): boolean {
  return typeof window !== 'undefined' && getTauriInvoke() !== null;
}

async function invokeOrThrow<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const inv = getTauriInvoke();
  if (!inv) {
    throw new Error('Z-Tag nécessite le mode application desktop Audio ToolZ (Tauri) pour accéder aux fichiers sur disque.');
  }
  return inv<T>(cmd, args);
}

export const zTagApi = {
  pickFiles: () => invokeOrThrow<string[]>('ztag_pick_files'),
  pickFolder: () => invokeOrThrow<string | null>('ztag_pick_folder'),
  readFile: (path: string) => invokeOrThrow<ZTagFileRecord>('ztag_read_file', { path }),
  scanFolder: (dirPath: string, recursive: boolean) =>
    invokeOrThrow<ZTagFileRecord[]>('ztag_scan_folder', { dirPath, recursive }),
  writeBatch: (items: ZTagWriteRequestItem[], createBackup: boolean, id3v2UseV23: boolean) =>
    invokeOrThrow<ZTagWriteBatchResult>('ztag_write_batch', {
      items,
      createBackup,
      id3v2UseV23,
    }),
  cancelBatch: () => invokeOrThrow<void>('ztag_cancel_batch'),
  restoreBackup: (backupId: string) =>
    invokeOrThrow<ZTagWriteItemResult[]>('ztag_restore_backup', { backupId }),
  listBackups: () => invokeOrThrow<ZTagBackupSummary[]>('ztag_list_backups'),
  listPendingRecovery: () => invokeOrThrow<ZTagPendingRecovery>('ztag_list_pending_recovery'),
  dismissRecovery: (backupId: string) => invokeOrThrow<void>('ztag_dismiss_recovery', { backupId }),
};
