/**
 * Planificateur pur de lecture / boucle Audio ToolZ.
 *
 * Garantit les 3 comportements obligatoires :
 * - Cas 1 : boucle désactivée -> lecture jusqu'à la fin puis arrêt (`loop: false`).
 * - Cas 2 : boucle activée SANS sélection -> la totalité du fichier `[0, total)` boucle en continu.
 * - Cas 3 : boucle activée AVEC sélection -> seule la zone `[start, end)` est répétée.
 */

export interface PlaybackLoopPlanInput {
  totalSamples: number;
  selectionStart: number;
  selectionEnd: number;
  loopRequested: boolean;
  isPaused: boolean;
  isResumingFromFast: boolean;
  currentSample: number;
  playMode: 'idle' | 'play' | 'loop' | 'reverse' | 'fast';
}

export interface PlaybackLoopPlan {
  loop: boolean;
  playStart: number;
  playEnd: number;
  offsetSamples: number;
  wholeFileLoop: boolean;
}

export function resolvePlaybackLoopPlan(input: PlaybackLoopPlanInput): PlaybackLoopPlan {
  const total = Math.max(0, Math.floor(input.totalSamples));
  if (total === 0) {
    return { loop: false, playStart: 0, playEnd: 0, offsetSamples: 0, wholeFileLoop: false };
  }

  const safeSelStart = Math.max(0, Math.min(total - 1, Math.floor(input.selectionStart)));
  const safeSelEnd = Math.max(0, Math.min(total, Math.floor(input.selectionEnd)));
  const hasSelection = safeSelEnd > safeSelStart;
  const curSample = Math.max(0, Math.min(total - 1, Math.round(input.currentSample)));

  // Cas 1 : boucle désactivée -> lecture normale jusqu'à la fin puis arrêt
  if (!input.loopRequested) {
    const resume = (input.isPaused && input.playMode === 'play') || input.isResumingFromFast;
    const playStart = resume ? curSample : safeSelStart;
    return {
      loop: false,
      playStart,
      playEnd: total,
      offsetSamples: 0,
      wholeFileLoop: false,
    };
  }

  const resumingLoop = (input.isPaused && input.playMode === 'loop') || input.isResumingFromFast;

  // Cas 2 : boucle activée SANS sélection -> tout le fichier [0, total) boucle automatiquement
  if (!hasSelection) {
    const offsetSamples = resumingLoop
      ? curSample
      : safeSelStart > 0 && safeSelStart < total
        ? safeSelStart
        : 0;
    return {
      loop: true,
      playStart: 0,
      playEnd: total,
      offsetSamples,
      wholeFileLoop: true,
    };
  }

  // Cas 3 : boucle activée AVEC sélection -> répétition stricte de [safeSelStart, safeSelEnd)
  const offsetSamples =
    resumingLoop && curSample >= safeSelStart && curSample < safeSelEnd
      ? curSample - safeSelStart
      : 0;
  return {
    loop: true,
    playStart: safeSelStart,
    playEnd: safeSelEnd,
    offsetSamples,
    wholeFileLoop: false,
  };
}

export interface CursorSeekPlan {
  loop: boolean;
  playStart: number;
  playEnd: number;
  offsetSamples: number;
}

/** Déplacement du curseur en lecture : conserve la boucle générale active sur tout le fichier. */
export function resolveCursorSeekPlan(input: {
  totalSamples: number;
  cursorSample: number;
  isLooping: boolean;
}): CursorSeekPlan {
  const total = Math.max(0, Math.floor(input.totalSamples));
  if (total === 0) return { loop: false, playStart: 0, playEnd: 0, offsetSamples: 0 };
  const clamped = Math.max(0, Math.min(total - 1, Math.floor(input.cursorSample)));
  if (input.isLooping) {
    return {
      loop: true,
      playStart: 0,
      playEnd: total,
      offsetSamples: clamped,
    };
  }
  return {
    loop: false,
    playStart: clamped,
    playEnd: total,
    offsetSamples: 0,
  };
}
