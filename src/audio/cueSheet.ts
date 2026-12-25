import type { CueTrackEntry } from './types';

export interface JoinableAudioTrack {
  title: string;
  performer?: string;
  sampleRate: number;
  channels: Float32Array[];
}

export function sanitizeCueText(value: string): string {
  return value.replace(/[\r\n"]+/g, ' ').trim();
}

/**
 * Converts a sample position to standard CUE MM:SS:FF timecode (75 frames/sec).
 */
export function samplesToCueTime(sample: number, sampleRate: number): string {
  if (!Number.isFinite(sample) || !Number.isFinite(sampleRate) || sampleRate <= 0 || sample <= 0) {
    return '00:00:00';
  }
  const totalFrames = Math.round((sample / sampleRate) * 75);
  const frames = totalFrames % 75;
  const totalSeconds = Math.floor(totalFrames / 75);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

/**
 * Parses standard CUE MM:SS:FF (75 frames/sec) into sample index.
 */
export function cueTimeToSamples(timecode: string, sampleRate: number): number {
  const match = timecode.trim().match(/^(\d+):(\d{1,2}):(\d{1,2})$/);
  if (!match || !Number.isFinite(sampleRate) || sampleRate <= 0) return 0;
  const minutes = parseInt(match[1], 10);
  const seconds = parseInt(match[2], 10);
  const frames = parseInt(match[3], 10);
  const totalSec = minutes * 60 + seconds + frames / 75;
  return Math.max(0, Math.round(totalSec * sampleRate));
}

export function buildCueSheet(options: {
  mixTitle: string;
  mixPerformer?: string;
  audioFileName: string;
  sampleRate: number;
  tracks: CueTrackEntry[];
}): string {
  const title = sanitizeCueText(options.mixTitle) || 'Mix Audio ToolZ';
  const performer = sanitizeCueText(options.mixPerformer || '');
  const audioName = sanitizeCueText(options.audioFileName) || 'Mix.wav';
  const lower = audioName.toLowerCase();
  const fileType = lower.endsWith('.mp3') ? 'MP3' : 'WAVE';

  const lines: string[] = ['REM COMMENT "Généré par Audio ToolZ"'];
  if (performer) {
    lines.push(`PERFORMER "${performer}"`);
  }
  lines.push(`TITLE "${title}"`);
  lines.push(`FILE "${audioName}" ${fileType}`);

  const sorted = [...options.tracks].sort((a, b) => a.startSample - b.startSample);
  sorted.forEach((tr, idx) => {
    const trackNum = String(idx + 1).padStart(2, '0');
    const trTitle = sanitizeCueText(tr.title) || `Piste ${trackNum}`;
    const trPerf = sanitizeCueText(tr.performer || '');
    const indexTime = samplesToCueTime(tr.startSample, options.sampleRate);
    lines.push(`  TRACK ${trackNum} AUDIO`);
    lines.push(`    TITLE "${trTitle}"`);
    if (trPerf) {
      lines.push(`    PERFORMER "${trPerf}"`);
    }
    lines.push(`    INDEX 01 ${indexTime}`);
  });

  return `${lines.join('\n')}\n`;
}

function unquoteCueValue(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function parseCueSheet(
  cueText: string,
  sampleRate: number,
  totalSamples?: number
): { mixTitle?: string; mixPerformer?: string; tracks: CueTrackEntry[] } {
  const lines = cueText.split(/\r?\n/);
  let mixTitle: string | undefined;
  let mixPerformer: string | undefined;

  let currentTrack: Partial<CueTrackEntry> | null = null;
  const tracks: CueTrackEntry[] = [];

  const flushTrack = () => {
    if (currentTrack && typeof currentTrack.startSample === 'number') {
      const num = currentTrack.trackNumber ?? tracks.length + 1;
      const clampedSample =
        typeof totalSamples === 'number' && totalSamples > 0
          ? Math.max(0, Math.min(totalSamples - 1, currentTrack.startSample))
          : Math.max(0, currentTrack.startSample);
      tracks.push({
        trackNumber: num,
        title: currentTrack.title || `Piste ${String(num).padStart(2, '0')}`,
        performer: currentTrack.performer,
        startSample: clampedSample,
      });
    }
    currentTrack = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('REM ')) continue;

    const trackMatch = line.match(/^TRACK\s+(\d+)\s+AUDIO/i);
    if (trackMatch) {
      flushTrack();
      currentTrack = {
        trackNumber: parseInt(trackMatch[1], 10),
      };
      continue;
    }

    const titleMatch = line.match(/^TITLE\s+(.+)$/i);
    if (titleMatch) {
      const val = unquoteCueValue(titleMatch[1]);
      if (currentTrack) currentTrack.title = val;
      else mixTitle = val;
      continue;
    }

    const perfMatch = line.match(/^PERFORMER\s+(.+)$/i);
    if (perfMatch) {
      const val = unquoteCueValue(perfMatch[1]);
      if (currentTrack) currentTrack.performer = val;
      else mixPerformer = val;
      continue;
    }

    const indexMatch = line.match(/^INDEX\s+01\s+(\d+:\d{1,2}:\d{1,2})/i);
    if (indexMatch && currentTrack) {
      currentTrack.startSample = cueTimeToSamples(indexMatch[1], sampleRate);
    }
  }
  flushTrack();

  tracks.sort((a, b) => a.startSample - b.startSample);
  return { mixTitle, mixPerformer, tracks };
}

export function findTrackAtSample(
  cueTracks: CueTrackEntry[] | undefined,
  sample: number
): CueTrackEntry | null {
  if (!cueTracks || cueTracks.length === 0) return null;
  let active = cueTracks[0];
  for (let i = 0; i < cueTracks.length; i++) {
    if (cueTracks[i].startSample <= sample) {
      active = cueTracks[i];
    } else {
      break;
    }
  }
  return active;
}

function resampleLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate || input.length === 0) {
    return new Float32Array(input);
  }
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLen);
  const last = input.length - 1;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(last, i0 + 1);
    const frac = pos - i0;
    out[i] = input[i0] * (1 - frac) + input[i1] * frac;
  }
  return out;
}

/**
 * Joins multiple audio tracks sequentially into a single continuous mix, normalizing
 * sample rates and channel counts (stereo if any track is stereo) and generating exact
 * CueTrackEntry offsets for each track.
 */
export function joinAudioTracks(
  tracks: JoinableAudioTrack[],
  targetSampleRate?: number
): {
  channels: Float32Array[];
  sampleRate: number;
  cueTracks: CueTrackEntry[];
} {
  if (tracks.length === 0) {
    return {
      channels: [new Float32Array(0), new Float32Array(0)],
      sampleRate: targetSampleRate ?? 44100,
      cueTracks: [],
    };
  }

  const outRate = targetSampleRate ?? tracks[0].sampleRate ?? 44100;
  const outChannelCount = tracks.some((t) => t.channels.length >= 2) ? 2 : 1;

  const prepared = tracks.map((t) => {
    const ch0 = resampleLinear(t.channels[0] ?? new Float32Array(0), t.sampleRate, outRate);
    if (outChannelCount === 1) {
      return [ch0];
    }
    const ch1 =
      t.channels.length >= 2
        ? resampleLinear(t.channels[1], t.sampleRate, outRate)
        : new Float32Array(ch0);
    return [ch0, ch1];
  });

  const totalSamples = prepared.reduce((acc, chs) => acc + (chs[0]?.length ?? 0), 0);
  const outChannels = Array.from(
    { length: outChannelCount },
    () => new Float32Array(totalSamples)
  );

  const cueTracks: CueTrackEntry[] = [];
  let cursor = 0;

  for (let i = 0; i < tracks.length; i++) {
    const len = prepared[i][0]?.length ?? 0;
    cueTracks.push({
      trackNumber: i + 1,
      title: sanitizeCueText(tracks[i].title) || `Piste ${String(i + 1).padStart(2, '0')}`,
      performer: sanitizeCueText(tracks[i].performer || '') || undefined,
      startSample: cursor,
    });
    for (let c = 0; c < outChannelCount; c++) {
      outChannels[c].set(prepared[i][c], cursor);
    }
    cursor += len;
  }

  return {
    channels: outChannels,
    sampleRate: outRate,
    cueTracks,
  };
}

// --- Extensions Z-Splitter (LOT 4.3) : parseur CUE détaillé (INDEX 00/01, pregaps, HTOA, multi-disques, validation) ---

export type CuePregapPolicy = 'append-prev' | 'prepend-next' | 'skip';

export interface DetailedCueTrack {
  trackNumber: number;
  title: string;
  performer: string;
  fileRef: string;
  index00Timecode: string | null;
  index01Timecode: string;
  index00Sec: number | null;
  index01Sec: number;
  pregapCmdSec: number;
  postgapCmdSec: number;
}

export interface DetailedCueHiddenTrack {
  startSec: number;
  endSec: number;
  startTimecode: string;
  endTimecode: string;
  durationSec: number;
}

export interface DetailedCueSheet {
  albumTitle: string;
  albumPerformer: string;
  genre: string;
  year: number | null;
  discNumber: number | null;
  discTotal: number | null;
  comment: string;
  fileRefs: string[];
  primaryFileRef: string;
  isMultiFile: boolean;
  tracks: DetailedCueTrack[];
  hiddenTrack: DetailedCueHiddenTrack | null;
  errors: string[];
  warnings: string[];
}

export interface ComputedCueSplitTrack {
  trackNumber: number;
  isHiddenTrack: boolean;
  title: string;
  performer: string;
  fileRef?: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  startTimecode: string;
  endTimecode: string;
  pregapSec: number;
  hasError: boolean;
  error: string | null;
}

/** Convertit strictement un timecode CUE MM:SS:FF (SS < 60, FF < 75) en secondes, ou null si invalide. */
export function parseCueTimecodeStrict(timecode: string): number | null {
  const m = timecode.trim().match(/^(\d{1,3}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const minutes = parseInt(m[1], 10);
  const seconds = parseInt(m[2], 10);
  const frames = parseInt(m[3], 10);
  if (seconds >= 60 || frames >= 75) return null;
  return minutes * 60 + seconds + frames / 75;
}

/** Formate des secondes en timecode CUE MM:SS:FF (75 trames/s). */
export function secondsToCueTimecode(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00:00';
  const totalFrames = Math.round(sec * 75);
  const frames = totalFrames % 75;
  const totalSec = Math.floor(totalFrames / 75);
  const seconds = totalSec % 60;
  const minutes = Math.floor(totalSec / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

/**
 * Parse complet d'une feuille CUE pour Z-Splitter :
 * - REM GENRE / DATE / DISCNUMBER / TOTALDISCS / COMMENT
 * - FILE (mono-fichier ou multi-fichiers)
 * - TRACK AUDIO, TITLE, PERFORMER, INDEX 00, INDEX 01, PREGAP, POSTGAP
 * - Détection piste cachée HTOA (INDEX 00 00:00:00 + INDEX 01 > 0 sur piste 01)
 * - Validation stricte des erreurs de syntaxe et cohérence temporelle.
 */
export function parseDetailedCueSheet(cueText: string, audioDurationSec?: number): DetailedCueSheet {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!cueText || !cueText.trim()) {
    return {
      albumTitle: '',
      albumPerformer: '',
      genre: '',
      year: null,
      discNumber: null,
      discTotal: null,
      comment: '',
      fileRefs: [],
      primaryFileRef: '',
      isMultiFile: false,
      tracks: [],
      hiddenTrack: null,
      errors: ['Le fichier CUE est vide.'],
      warnings,
    };
  }

  const lines = cueText.split(/\r?\n/);
  let albumTitle = '';
  let albumPerformer = '';
  let genre = '';
  let year: number | null = null;
  let discNumber: number | null = null;
  let discTotal: number | null = null;
  let comment = '';
  const fileRefs: string[] = [];
  let currentFile = '';

  let cur: {
    trackNumber: number;
    title: string;
    performer: string;
    fileRef: string;
    index00Timecode: string | null;
    index01Timecode: string | null;
    index00Sec: number | null;
    index01Sec: number | null;
    pregapCmdSec: number;
    postgapCmdSec: number;
  } | null = null;

  const tracks: DetailedCueTrack[] = [];

  const flush = () => {
    if (!cur) return;
    if (cur.index01Sec === null || cur.index01Timecode === null) {
      errors.push(`Piste ${String(cur.trackNumber).padStart(2, '0')} : INDEX 01 manquant.`);
    } else {
      if (cur.index00Sec !== null && cur.index00Sec > cur.index01Sec) {
        errors.push(
          `Piste ${String(cur.trackNumber).padStart(2, '0')} : INDEX 00 (${cur.index00Timecode}) est postérieur à INDEX 01 (${cur.index01Timecode}).`
        );
      }
      tracks.push({
        trackNumber: cur.trackNumber,
        title: cur.title || `Piste ${String(cur.trackNumber).padStart(2, '0')}`,
        performer: cur.performer || albumPerformer,
        fileRef: cur.fileRef,
        index00Timecode: cur.index00Timecode,
        index01Timecode: cur.index01Timecode,
        index00Sec: cur.index00Sec,
        index01Sec: cur.index01Sec,
        pregapCmdSec: cur.pregapCmdSec,
        postgapCmdSec: cur.postgapCmdSec,
      });
    }
    cur = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const remMatch = line.match(/^REM\s+(\S+)\s+(.+)$/i);
    if (remMatch) {
      const key = remMatch[1].toUpperCase();
      const val = unquoteCueValue(remMatch[2]);
      if (key === 'GENRE') genre = val;
      else if (key === 'DATE') {
        const y = parseInt(val.slice(0, 4), 10);
        if (Number.isFinite(y) && y > 1900 && y < 2200) year = y;
      } else if (key === 'DISCNUMBER') {
        const dn = parseInt(val, 10);
        if (Number.isFinite(dn) && dn > 0) discNumber = dn;
      } else if (key === 'TOTALDISCS') {
        const dt = parseInt(val, 10);
        if (Number.isFinite(dt) && dt > 0) discTotal = dt;
      } else if (key === 'COMMENT') {
        comment = val;
      }
      continue;
    }

    const fileMatch = line.match(/^FILE\s+(?:"([^"]+)"|(\S+))\s+(\S+)/i);
    if (fileMatch) {
      flush();
      currentFile = (fileMatch[1] ?? fileMatch[2] ?? '').trim();
      if (currentFile && !fileRefs.includes(currentFile)) {
        fileRefs.push(currentFile);
      }
      continue;
    }

    const trackMatch = line.match(/^TRACK\s+(\d+)\s+(\S+)/i);
    if (trackMatch) {
      flush();
      const mode = trackMatch[2].toUpperCase();
      if (mode !== 'AUDIO') {
        warnings.push(`Piste ${trackMatch[1]} ignorée (type ${mode} non audio).`);
        continue;
      }
      cur = {
        trackNumber: parseInt(trackMatch[1], 10),
        title: '',
        performer: '',
        fileRef: currentFile,
        index00Timecode: null,
        index01Timecode: null,
        index00Sec: null,
        index01Sec: null,
        pregapCmdSec: 0,
        postgapCmdSec: 0,
      };
      continue;
    }

    const titleMatch = line.match(/^TITLE\s+(.+)$/i);
    if (titleMatch) {
      const val = unquoteCueValue(titleMatch[1]);
      if (cur) cur.title = val;
      else albumTitle = val;
      continue;
    }

    const perfMatch = line.match(/^PERFORMER\s+(.+)$/i);
    if (perfMatch) {
      const val = unquoteCueValue(perfMatch[1]);
      if (cur) cur.performer = val;
      else albumPerformer = val;
      continue;
    }

    const indexMatch = line.match(/^INDEX\s+(\d{2})\s+(\S+)/i);
    if (indexMatch && cur) {
      const idxNum = indexMatch[1];
      const tc = indexMatch[2].trim();
      const parsedSec = parseCueTimecodeStrict(tc);
      if (parsedSec === null) {
        errors.push(`Ligne ${i + 1} : timecode INDEX ${idxNum} invalide (« ${tc} »).`);
        continue;
      }
      if (idxNum === '00') {
        cur.index00Timecode = tc;
        cur.index00Sec = parsedSec;
      } else if (idxNum === '01') {
        cur.index01Timecode = tc;
        cur.index01Sec = parsedSec;
      }
      continue;
    }

    const pregapMatch = line.match(/^PREGAP\s+(\S+)/i);
    if (pregapMatch && cur) {
      const sec = parseCueTimecodeStrict(pregapMatch[1]);
      if (sec !== null) cur.pregapCmdSec = sec;
      else errors.push(`Ligne ${i + 1} : PREGAP invalide (« ${pregapMatch[1]} »).`);
      continue;
    }

    const postgapMatch = line.match(/^POSTGAP\s+(\S+)/i);
    if (postgapMatch && cur) {
      const sec = parseCueTimecodeStrict(postgapMatch[1]);
      if (sec !== null) cur.postgapCmdSec = sec;
      else errors.push(`Ligne ${i + 1} : POSTGAP invalide (« ${postgapMatch[1]} »).`);
      continue;
    }
  }
  flush();

  if (fileRefs.length === 0) {
    errors.push('Aucune directive FILE trouvée dans la feuille CUE.');
  }
  if (tracks.length === 0) {
    errors.push('Aucune piste AUDIO valide trouvée dans la feuille CUE.');
  }

  const isMultiFile = fileRefs.length > 1;
  if (isMultiFile) {
    warnings.push(`Feuille CUE multi-fichiers détectée (${fileRefs.length} références FILE) : découpage en une seule passe activé si tous les fichiers sont présents dans le dossier du CUE.`);
  }

  // Vérification de la monotonie temporelle (sur un même fichier)
  for (let i = 1; i < tracks.length; i++) {
    const prev = tracks[i - 1];
    const next = tracks[i];
    if (prev.fileRef === next.fileRef) {
      if (next.index01Sec <= prev.index01Sec) {
        errors.push(
          `Incohérence temporelle : piste ${next.trackNumber} (${next.index01Timecode}) <= piste ${prev.trackNumber} (${prev.index01Timecode}).`
        );
      }
      if (next.index00Sec !== null && next.index00Sec < prev.index01Sec) {
        errors.push(
          `Incohérence temporelle : INDEX 00 de la piste ${next.trackNumber} (${next.index00Timecode}) précède INDEX 01 de la piste ${prev.trackNumber}.`
        );
      }
    }
  }

  if (typeof audioDurationSec === 'number' && Number.isFinite(audioDurationSec) && audioDurationSec > 0) {
    for (const tr of tracks) {
      if (tr.index01Sec >= audioDurationSec) {
        errors.push(
          `Piste ${String(tr.trackNumber).padStart(2, '0')} : INDEX 01 (${tr.index01Timecode}) dépasse la durée du fichier audio (${secondsToCueTimecode(audioDurationSec)}).`
        );
      }
    }
  }

  // Détection piste cachée (HTOA) : piste 1 avec INDEX 01 > 0 (et éventuellement INDEX 00 à 00:00:00)
  let hiddenTrack: DetailedCueHiddenTrack | null = null;
  if (tracks.length > 0 && tracks[0].index01Sec > 0.25) {
    const startSec = tracks[0].index00Sec ?? 0;
    const endSec = tracks[0].index01Sec;
    if (endSec > startSec + 0.25) {
      hiddenTrack = {
        startSec,
        endSec,
        startTimecode: secondsToCueTimecode(startSec),
        endTimecode: secondsToCueTimecode(endSec),
        durationSec: endSec - startSec,
      };
    }
  }

  return {
    albumTitle,
    albumPerformer,
    genre,
    year,
    discNumber,
    discTotal,
    comment,
    fileRefs,
    primaryFileRef: fileRefs[0] ?? '',
    isMultiFile,
    tracks,
    hiddenTrack,
    errors,
    warnings,
  };
}

/**
 * Calcule les bornes exactes (startSec, endSec, durationSec, pregapSec) de chaque piste à découper
 * selon la politique de pregap et l'option d'extraction de piste cachée HTOA.
 */
export function computeCueSplitRanges(
  tracks: DetailedCueTrack[],
  totalDurationSec: number,
  options: {
    pregapPolicy: CuePregapPolicy;
    includeHiddenTrack: boolean;
    hiddenTrack?: DetailedCueHiddenTrack | null;
    fileDurations?: Record<string, number>;
  }
): ComputedCueSplitTrack[] {
  const out: ComputedCueSplitTrack[] = [];

  if (options.includeHiddenTrack && options.hiddenTrack && options.hiddenTrack.durationSec > 0) {
    const ht = options.hiddenTrack;
    const firstFileRef = tracks[0]?.fileRef;
    const htFileDur = (firstFileRef && options.fileDurations?.[firstFileRef]) || totalDurationSec;
    out.push({
      trackNumber: 0,
      isHiddenTrack: true,
      title: 'Piste cachée (HTOA)',
      performer: tracks[0]?.performer ?? '',
      fileRef: firstFileRef,
      startSec: ht.startSec,
      endSec: ht.endSec,
      durationSec: ht.durationSec,
      startTimecode: ht.startTimecode,
      endTimecode: ht.endTimecode,
      pregapSec: 0,
      hasError: ht.endSec > htFileDur,
      error: ht.endSec > htFileDur ? 'La piste cachée dépasse la durée du fichier audio.' : null,
    });
  }

  for (let i = 0; i < tracks.length; i++) {
    const cur = tracks[i];
    const next = tracks[i + 1] ?? null;
    const sameFileAsNext = Boolean(next && (!cur.fileRef || !next.fileRef || cur.fileRef === next.fileRef));
    const fileDur = (cur.fileRef && options.fileDurations?.[cur.fileRef]) || totalDurationSec;

    const startSec =
      options.pregapPolicy === 'prepend-next' && cur.index00Sec !== null && i > 0 && (!tracks[i - 1].fileRef || tracks[i - 1].fileRef === cur.fileRef)
        ? cur.index00Sec
        : cur.index01Sec;

    let endSec = fileDur;
    if (sameFileAsNext && next) {
      if (options.pregapPolicy === 'append-prev') {
        endSec = next.index01Sec;
      } else {
        // 'skip' ou 'prepend-next' : la piste précédente s'arrête à INDEX 00 de la suivante si présent
        endSec = next.index00Sec !== null ? next.index00Sec : next.index01Sec;
      }
    }

    const pregapSec =
      cur.index00Sec !== null && cur.index01Sec > cur.index00Sec
        ? cur.index01Sec - cur.index00Sec
        : cur.pregapCmdSec;

    const durationSec = Math.max(0, endSec - startSec);
    let error: string | null = null;
    if (startSec < 0 || startSec >= fileDur) {
      error = 'Index de début hors limites du fichier audio.';
    } else if (endSec <= startSec) {
      error = 'Durée calculée nulle ou négative.';
    } else if (endSec > fileDur + 0.05) {
      error = 'Index de fin dépasse la durée du fichier audio.';
    }

    out.push({
      trackNumber: cur.trackNumber,
      isHiddenTrack: false,
      title: cur.title,
      performer: cur.performer,
      fileRef: cur.fileRef,
      startSec,
      endSec: Math.min(endSec, fileDur),
      durationSec,
      startTimecode: secondsToCueTimecode(startSec),
      endTimecode: secondsToCueTimecode(Math.min(endSec, fileDur)),
      pregapSec,
      hasError: error !== null,
      error,
    });
  }

  return out;
}
