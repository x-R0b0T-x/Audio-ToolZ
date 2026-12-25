/**
 * Fondation de qualité visuelle et de cadence adaptative (Section 18 de l'architecture).
 * - 4 modes configurables : low (Basse), medium (Moyenne), high (Haute), auto (Automatique) ;
 * - Pause automatique quand la vue ou le document est masqué ;
 * - Plafond FPS et saut d'images lentes (frame skip) ;
 * - Mesure de frametime (moyenne et p95) pour le pilotage du mode auto et la validation perf.
 * Ne modifie jamais les calculs audio ni les mesures des analyseurs.
 */

export type VisualQualityMode = 'low' | 'medium' | 'high' | 'auto';
export type VisualQualityTier = 'low' | 'medium' | 'high';

export interface VisualQualityBudget {
  mode: VisualQualityMode;
  tier: VisualQualityTier;
  targetFps: number;
  particleScale: number;
  allowBloom: boolean;
  allowShadowBlur: boolean;
  dprCap: number;
}

export interface FrameTelemetry {
  samples: number;
  avgFrameMs: number;
  p95FrameMs: number;
  measuredFps: number;
  droppedFrames: number;
}

const STORAGE_KEY = 'audiotoolz.visualQuality';
const VALID_MODES: ReadonlySet<VisualQualityMode> = new Set(['low', 'medium', 'high', 'auto']);

const TIER_PRESETS: Record<VisualQualityTier, Omit<VisualQualityBudget, 'mode' | 'tier'>> = {
  low: {
    targetFps: 30,
    particleScale: 0.35,
    allowBloom: false,
    allowShadowBlur: false,
    dprCap: 1,
  },
  medium: {
    targetFps: 45,
    particleScale: 0.7,
    allowBloom: true,
    allowShadowBlur: false,
    dprCap: 1.5,
  },
  high: {
    targetFps: 60,
    particleScale: 1,
    allowBloom: true,
    allowShadowBlur: true,
    dprCap: 2,
  },
};

export function readVisualQualityMode(): VisualQualityMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) as VisualQualityMode | null;
    return raw && VALID_MODES.has(raw) ? raw : 'auto';
  } catch {
    return 'auto';
  }
}

export function writeVisualQualityMode(mode: VisualQualityMode): void {
  if (!VALID_MODES.has(mode)) return;
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* storage unavailable */
  }
}

export function resolveVisualQualityBudget(
  mode: VisualQualityMode,
  options: { gpuCapable?: boolean; autoTier?: VisualQualityTier } = {}
): VisualQualityBudget {
  let tier: VisualQualityTier;
  if (mode === 'auto') {
    if (options.autoTier) {
      tier = options.autoTier;
    } else {
      tier = options.gpuCapable ? 'high' : 'medium';
    }
  } else {
    tier = mode;
  }
  const preset = TIER_PRESETS[tier];
  return {
    mode,
    tier,
    targetFps: preset.targetFps,
    particleScale: preset.particleScale,
    allowBloom: preset.allowBloom && (options.gpuCapable ?? true),
    allowShadowBlur: preset.allowShadowBlur,
    dprCap: preset.dprCap,
  };
}

/**
 * Mesure glissante des temps de rendu (tampon circulaire sans allocation par image)
 * et décision d'adaptation progressive pour le mode Automatique.
 */
export class VisualPerformanceMonitor {
  private readonly ring: Float64Array;
  private readonly sorted: Float64Array;
  private pos = 0;
  private count = 0;
  private droppedFrames = 0;
  private tier: VisualQualityTier;

  constructor(initialTier: VisualQualityTier = 'high', windowSize = 60) {
    const size = Math.max(8, Math.round(windowSize));
    this.ring = new Float64Array(size);
    this.sorted = new Float64Array(size);
    this.tier = initialTier;
  }

  private computeP95FrameMs(): number {
    if (this.count === 0) return 0;
    for (let i = 0; i < this.count; i++) {
      this.sorted[i] = this.ring[i];
    }
    const view = this.sorted.subarray(0, this.count);
    view.sort();
    const p95Idx = Math.min(this.count - 1, Math.floor((this.count - 1) * 0.95));
    return view[p95Idx];
  }

  recordFrame(drawDurationMs: number, frameBudgetMs = 16.67): VisualQualityTier {
    if (!Number.isFinite(drawDurationMs) || drawDurationMs < 0) return this.tier;
    this.ring[this.pos] = drawDurationMs;
    this.pos = (this.pos + 1) % this.ring.length;
    if (this.count < this.ring.length) this.count++;
    if (drawDurationMs > frameBudgetMs * 1.5) this.droppedFrames++;

    if (this.count >= 16) {
      const p95 = this.computeP95FrameMs();
      if (p95 > frameBudgetMs * 1.35) {
        if (this.tier === 'high') this.tier = 'medium';
        else if (this.tier === 'medium') this.tier = 'low';
      } else if (p95 < frameBudgetMs * 0.55) {
        if (this.tier === 'low') this.tier = 'medium';
        else if (this.tier === 'medium') this.tier = 'high';
      }
    }
    return this.tier;
  }

  getAutoTier(): VisualQualityTier {
    return this.tier;
  }

  getTelemetry(): FrameTelemetry {
    if (this.count === 0) {
      return { samples: 0, avgFrameMs: 0, p95FrameMs: 0, measuredFps: 0, droppedFrames: this.droppedFrames };
    }
    let sum = 0;
    for (let i = 0; i < this.count; i++) {
      sum += this.ring[i];
    }
    const avgFrameMs = sum / this.count;
    const p95FrameMs = this.computeP95FrameMs();
    const measuredFps = avgFrameMs > 0 ? Math.min(240, 1000 / avgFrameMs) : 0;
    return {
      samples: this.count,
      avgFrameMs,
      p95FrameMs,
      measuredFps,
      droppedFrames: this.droppedFrames,
    };
  }
}

export interface VisualLoopOptions {
  targetFps: number;
  isVisible?: () => boolean;
  onDraw: (nowMs: number, dtMs: number) => void;
  maxSlowFrameMs?: number;
  schedule?: (cb: (nowMs: number) => void) => number;
  cancel?: (id: number) => void;
  now?: () => number;
}

export interface VisualLoopHandle {
  start(): void;
  stop(): void;
  setTargetFps(fps: number): void;
  isRunning(): boolean;
  getSkippedCount(): number;
}

/**
 * Boucle visuelle cadencée :
 * - se suspend automatiquement quand le document ou le panneau est masqué ;
 * - respecte le plafond FPS configuré ;
 * - saute l'image suivante si une image précédente a dépassé le seuil critique (frame skip).
 */
export function createVisualLoop(options: VisualLoopOptions): VisualLoopHandle {
  const schedule = options.schedule ?? ((cb) => requestAnimationFrame(cb));
  const cancel = options.cancel ?? ((id) => cancelAnimationFrame(id));
  const nowFn = options.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const maxSlowMs = options.maxSlowFrameMs ?? 28;

  let minIntervalMs = 1000 / Math.max(5, Math.min(120, options.targetFps));
  let running = false;
  let rafId = 0;
  let lastDrawMs = -1;
  let skipNext = false;
  let skippedCount = 0;

  const isVisible = () => {
    if (typeof document !== 'undefined' && document.hidden) return false;
    return options.isVisible ? options.isVisible() : true;
  };

  const tick = (ts: number) => {
    if (!running) return;
    rafId = schedule(tick);
    if (!isVisible()) {
      lastDrawMs = ts;
      return;
    }
    if (skipNext) {
      skipNext = false;
      skippedCount++;
      lastDrawMs = ts;
      return;
    }
    const elapsed = lastDrawMs >= 0 ? ts - lastDrawMs : minIntervalMs;
    if (elapsed + 0.5 < minIntervalMs) return;

    const t0 = nowFn();
    options.onDraw(ts, elapsed);
    const drawCost = nowFn() - t0;
    lastDrawMs = ts;
    if (drawCost > maxSlowMs) {
      skipNext = true;
    }
  };

  return {
    start() {
      if (running) return;
      running = true;
      lastDrawMs = -1;
      skipNext = false;
      rafId = schedule(tick);
    },
    stop() {
      if (!running) return;
      running = false;
      if (rafId) {
        cancel(rafId);
        rafId = 0;
      }
    },
    setTargetFps(fps: number) {
      minIntervalMs = 1000 / Math.max(5, Math.min(120, fps));
    },
    isRunning() {
      return running;
    },
    getSkippedCount() {
      return skippedCount;
    },
  };
}
