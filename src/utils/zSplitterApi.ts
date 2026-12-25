/**
 * API TypeScript dédiée à Z-Splitter (LOT 4.3) : pont typé vers les commandes Tauri 2 (`src-tauri/src/splitter.rs`)
 * et fonctions pures de nommage / détection de collisions.
 */

import type { ComputedCueSplitTrack } from '../audio/cueSheet';
import type { ZTagCoverAction } from './zTagApi';
import { isReservedWindowsFileName, sanitizeWindowsFileName } from './zTagTransforms';

export type ZSplitterOutputFormat = 'auto' | 'wav16' | 'wav24' | 'flac';

export interface ZSplitterAudioProbe {
  path: string;
  fileName: string;
  extension: string;
  formatLabel: string;
  supported: boolean;
  splitModeNote: string;
  durationSecs: number;
  sampleRate: number;
  channels: number;
  bitDepth: number | null;
  bitrateKbps: number | null;
  error: string | null;
}

export interface ZSplitterCueLoadResult {
  cuePath: string;
  cueText: string;
  resolvedAudioPath: string | null;
  audioExists: boolean;
  audioProbe: ZSplitterAudioProbe | null;
  defaultOutputDir: string;
}

export interface ZSplitterTrackRequest {
  trackNumber: number;
  title: string;
  artist: string;
  startSec: number;
  endSec: number;
  outputFileName: string;
  sourceAudioPath?: string;
}

export interface ZSplitterExecuteRequest {
  sourceAudioPath: string;
  outputDir: string;
  outputFormat: ZSplitterOutputFormat;
  writeTags: boolean;
  album: string;
  albumArtist: string;
  genre: string;
  year: number | null;
  discNumber: number | null;
  discTotal: number | null;
  coverAction: ZTagCoverAction | null;
  tracks: ZSplitterTrackRequest[];
}

export interface ZSplitterTrackResult {
  trackNumber: number;
  title: string;
  outputPath: string;
  status: 'ok' | 'failed' | 'cancelled';
  methodUsed: string;
  warning: string | null;
  error: string | null;
}

export interface ZSplitterExecuteResult {
  cancelled: boolean;
  succeededCount: number;
  failedCount: number;
  cancelledCount: number;
  results: ZSplitterTrackResult[];
}

export interface ZSplitterProgressEvent {
  currentIndex: number;
  totalTracks: number;
  trackTitle: string;
  percent: number;
}

/** Détermine l'extension de sortie réellement produite selon le format source et le mode choisi. */
export function resolveSplitterOutputExtension(
  sourceExt: string,
  outputFormat: ZSplitterOutputFormat
): string {
  if (outputFormat === 'wav16' || outputFormat === 'wav24') return 'wav';
  if (outputFormat === 'flac') return 'flac';
  const ext = sourceExt.replace(/^\./, '').toLowerCase();
  if (ext === 'wav') return 'wav';
  if (ext === 'aiff' || ext === 'aif') return 'aiff';
  if (ext === 'mp3') return 'mp3';
  if (ext === 'flac') return 'flac';
  // M4A / OGG en mode auto -> réencodage WAV 16-bit explicite
  return 'wav';
}

/** Génère un nom de fichier Windows-sûr pour une piste découpée à partir d'un modèle (`{track} - {artist} - {title}`). */
export function formatSplitTrackFileName(
  template: string,
  track: { trackNumber: number; title: string; performer: string },
  album: string,
  outputExt: string
): string {
  const num = String(track.trackNumber).padStart(2, '0');
  const artist = track.performer.trim() || 'Unknown Artist';
  const title = track.title.trim() || `Piste ${num}`;
  const replaced = template
    .replace(/\{track\}|%n/gi, num)
    .replace(/\{artist\}|%a/gi, artist)
    .replace(/\{title\}|%t/gi, title)
    .replace(/\{album\}|%b/gi, album.trim() || 'Album');
  const clean = sanitizeWindowsFileName(replaced) || `track_${num}`;
  const ext = outputExt.replace(/^\./, '').toLowerCase() || 'wav';
  return `${clean}.${ext}`;
}

export interface ZSplitterPreviewItem {
  track: ComputedCueSplitTrack;
  outputFileName: string;
  collision: boolean;
  reservedName: boolean;
  error: string | null;
}

/** Calcule les noms de sortie et détecte collisions intra-lot et noms réservés Windows avant le découpage. */
export function buildSplitterPreviewPlan(
  tracks: ComputedCueSplitTrack[],
  template: string,
  album: string,
  outputExt: string
): { items: ZSplitterPreviewItem[]; hasBlockingErrors: boolean; collisionNames: string[] } {
  const counts = new Map<string, number>();
  const rawNames = tracks.map((t) => formatSplitTrackFileName(template, t, album, outputExt));
  for (const name of rawNames) {
    const k = name.toLowerCase();
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const collisionNames: string[] = [];
  const items: ZSplitterPreviewItem[] = tracks.map((track, idx) => {
    const outputFileName = rawNames[idx];
    const collision = (counts.get(outputFileName.toLowerCase()) ?? 0) > 1;
    const reservedName = isReservedWindowsFileName(outputFileName);
    if (collision && !collisionNames.includes(outputFileName)) {
      collisionNames.push(outputFileName);
    }
    const error = track.error
      ?? (reservedName ? `Nom réservé Windows : ${outputFileName}` : null)
      ?? (collision ? `Collision de nom : « ${outputFileName} » généré plusieurs fois.` : null);
    return { track, outputFileName, collision, reservedName, error };
  });
  const hasBlockingErrors = items.some((it) => Boolean(it.error));
  return { items, hasBlockingErrors, collisionNames };
}

type TauriInvoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
type TauriListen = <T>(
  event: string,
  handler: (event: { payload: T }) => void
) => Promise<() => void>;

function getTauriInvoke(): TauriInvoke | null {
  const win = window as unknown as {
    __TAURI__?: { core?: { invoke?: TauriInvoke } };
    __TAURI_INTERNALS__?: { invoke?: TauriInvoke };
  };
  return win.__TAURI__?.core?.invoke ?? win.__TAURI_INTERNALS__?.invoke ?? null;
}

export function isZSplitterDesktopAvailable(): boolean {
  return typeof window !== 'undefined' && getTauriInvoke() !== null;
}

async function invokeOrThrow<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const inv = getTauriInvoke();
  if (!inv) {
    throw new Error('Z-Splitter nécessite le mode application desktop Audio ToolZ (Tauri).');
  }
  return inv<T>(cmd, args);
}

export async function listenZSplitterProgress(
  onProgress: (ev: ZSplitterProgressEvent) => void
): Promise<() => void> {
  const win = window as unknown as {
    __TAURI__?: { event?: { listen?: TauriListen } };
  };
  const listen = win.__TAURI__?.event?.listen;
  if (!listen) return () => {};
  return listen<ZSplitterProgressEvent>('zsplitter-progress', (e) => onProgress(e.payload));
}

export const zSplitterApi = {
  pickCue: () => invokeOrThrow<string | null>('zsplitter_pick_cue'),
  pickAudio: () => invokeOrThrow<string | null>('zsplitter_pick_audio'),
  pickOutputDir: () => invokeOrThrow<string | null>('zsplitter_pick_output_dir'),
  probeAudio: (path: string) => invokeOrThrow<ZSplitterAudioProbe>('zsplitter_probe_audio', { path }),
  readCueAndProbe: (cuePath: string) =>
    invokeOrThrow<ZSplitterCueLoadResult>('zsplitter_read_cue_and_probe', { cuePath }),
  execute: (req: ZSplitterExecuteRequest) =>
    invokeOrThrow<ZSplitterExecuteResult>('zsplitter_execute', { req }),
  cancel: () => invokeOrThrow<void>('zsplitter_cancel'),
};
