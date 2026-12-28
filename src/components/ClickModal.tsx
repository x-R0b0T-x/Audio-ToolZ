import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createTx, getLocale, tx } from '../i18n/uiStrings';
import { type PreviewBand, audioEngine } from '../audio/engine';
import type { AudioDocument } from '../audio/types';
import { targetRange } from '../audio/effectsModel.mjs';
import { MIN_SAMPLES, removeClicks } from '../audio/declick.mjs';
import { EffectPanel } from './EffectPanel';
import { EffectParameter } from './EffectParameter';
import { BloomSceneRenderer, cssColorToRgb01 } from '../utils/webglBloom';
import { isWebGL2Available, useGpuMode } from '../utils/gpuMode';
import { useTheme } from '../utils/theme';
import { getThemePalette } from '../utils/themePalette';
import { useI18n } from '../i18n';
import './denoiser.css';

type Props = {
  document: AudioDocument;
  onStartPreview: (
    channels: Float32Array[],
    rate: number,
    gain?: number,
    bands?: PreviewBand[]
  ) => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
};

type Analysis = {
  key: string;
  channels: Float32Array[];
  marks: number[];
  cracklesFixed: number;
};

const MAX_SECONDS = 600;
const SW = 520;
const SH = 150;
const SL = 10;
const ST = 10;
const SPW = 500;
const SPH = 130;
type VinylPreset = {
  nameFr: string;
  nameEn: string;
  tolerance: number;
  maxMs: number;
  popStrength: number;
  decrackle: number;
};
const LEVELS: VinylPreset[] = [
  { nameFr: 'Prudent', nameEn: 'Gentle', tolerance: 1800, maxMs: 4, popStrength: 0, decrackle: 0 },
  { nameFr: 'Vinyle propre', nameEn: 'Clean vinyl', tolerance: 1000, maxMs: 6, popStrength: 25, decrackle: 15 },
  { nameFr: 'Vinyle usé', nameEn: 'Worn vinyl', tolerance: 650, maxMs: 10, popStrength: 55, decrackle: 45 },
  { nameFr: 'Gros scratchs', nameEn: 'Heavy scratches', tolerance: 450, maxMs: 18, popStrength: 80, decrackle: 35 },
  { nameFr: 'Restauration max', nameEn: 'Max restore', tolerance: 300, maxMs: 20, popStrength: 90, decrackle: 70 },
];
const COL_WAVE = cssColorToRgb01('#bd93f9');
const COL_WAVE_MATRIX = cssColorToRgb01('#7dffa0');
const COL_CLICK = cssColorToRgb01('#ff5555');
const COL_HEAD = cssColorToRgb01('#39ff14');

export function ClickModal(p: Props) {
  const { theme } = useTheme();
  const isMatrix = theme === 'matrix';
  const { lang } = useI18n();
  const T = createTx(lang);
  const fmt = new Intl.NumberFormat(getLocale(lang));

  const doc = p.document;
  const rate = doc.sampleRate;
  const [tolerance, setTolerance] = useState(1800);
  const [maxMs, setMaxMs] = useState(4);
  const [popStrength, setPopStrength] = useState(0);
  const [decrackle, setDecrackle] = useState(0);
  const [stereoVinyl, setStereoVinyl] = useState(true);
  const [diffMode, setDiffMode] = useState(false);
  const [touched, setTouched] = useState(false);
  const [applying, setApplying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [analysis, setAnalysis] = useState<Analysis | null>(null);

  const [gpuEnabled] = useGpuMode();
  const gpuActive = gpuEnabled && isWebGL2Available();
  const gpuRef = useRef(gpuActive);
  gpuRef.current = gpuActive;

  const range = useMemo(() => {
    const r = targetRange(doc.selection, doc.channels[0]?.length ?? 0);
    return { start: r.start, end: r.end };
  }, [doc]);

  const source = useMemo(
    () => doc.channels.map((c) => c.subarray(range.start, range.end)),
    [doc, range]
  );

  const n = source[0]?.length ?? 0;
  const tooShort = n < MIN_SAMPLES;
  const tooLong = n > MAX_SECONDS * rate;
  const key = `${tolerance}:${maxMs}:${popStrength}:${decrackle}:${stereoVinyl ? 1 : 0}`;
  const diffModeRef = useRef(diffMode);
  diffModeRef.current = diffMode;

  const buildPreviewChannels = (cleaned: Float32Array[], listenDiff: boolean): Float32Array[] => {
    if (!listenDiff) return cleaned;
    return cleaned.map((ch, idx) => {
      const src = source[idx] ?? source[0];
      const diff = new Float32Array(ch.length);
      for (let i = 0; i < ch.length; i++) {
        diff[i] = Math.max(-1, Math.min(1, (src[i] - ch[i]) * 2.2));
      }
      return diff;
    });
  };

  const callbacks = useRef(p);
  callbacks.current = p;

  const headRef = useRef<SVGPathElement>(null);
  const bloomCanvas = useRef<HTMLCanvasElement | null>(null);
  const bloomRenderer = useRef<BloomSceneRenderer | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const jobIdRef = useRef(0);

  useEffect(() => {
    try {
      workerRef.current = new Worker(
        new URL('../audio/popClick.worker.ts', import.meta.url),
        { type: 'module' }
      );
    } catch {
      workerRef.current = null;
    }
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const node = bloomCanvas.current;
    if (!gpuActive || !node) {
      bloomRenderer.current?.dispose();
      bloomRenderer.current = null;
      return;
    }
    try {
      bloomRenderer.current = new BloomSceneRenderer(node);
    } catch {
      bloomRenderer.current = null;
    }
    return () => {
      bloomRenderer.current?.dispose();
      bloomRenderer.current = null;
    };
  }, [gpuActive]);

  useEffect(() => {
    if (!n || tooShort || tooLong || !touched) {
      setAnalysis(null);
      setBusy(false);
      return;
    }
    setBusy(true);
    const currentJobId = ++jobIdRef.current;
    const runKey = `${tolerance}:${maxMs}:${popStrength}:${decrackle}:${stereoVinyl ? 1 : 0}`;

    const timer = window.setTimeout(() => {
      const finishSuccess = (channels: Float32Array[], marks: number[], cracklesFixed = 0) => {
        if (jobIdRef.current !== currentJobId) return;
        setAnalysis({ key: runKey, channels, marks, cracklesFixed });
        setError('');
        setBusy(false);
        callbacks.current.onStartPreview(buildPreviewChannels(channels, diffModeRef.current), rate);
      };

      const finishError = (err: unknown) => {
        if (jobIdRef.current !== currentJobId) return;
        setError(String(err));
        setBusy(false);
      };

      const worker = workerRef.current;
      if (worker) {
        const copies = source.map((ch) => new Float32Array(ch));
        const onMessage = (event: MessageEvent) => {
          const data = event.data;
          if (!data || data.id !== currentJobId) return;
          worker.removeEventListener('message', onMessage);
          worker.removeEventListener('error', onWorkerError);
          if (data.ok) finishSuccess(data.channels, data.marks, data.cracklesFixed ?? 0);
          else finishError(data.error);
        };
        const onWorkerError = (ev: ErrorEvent) => {
          worker.removeEventListener('message', onMessage);
          worker.removeEventListener('error', onWorkerError);
          try {
            const fallback = removeClicks(source, rate, {
              tolerance,
              maxMs,
              stereoVinyl,
              popStrength,
              decrackle,
            });
            finishSuccess(
              fallback.channels,
              fallback.events.map((c) => c.start),
              fallback.cracklesFixed ?? 0
            );
          } catch (e) {
            finishError(e ?? ev.message);
          }
        };
        worker.addEventListener('message', onMessage);
        worker.addEventListener('error', onWorkerError);
        worker.postMessage(
          {
            id: currentJobId,
            channels: copies,
            sampleRate: rate,
            tolerance,
            maxMs,
            stereoVinyl,
            popStrength,
            decrackle,
          },
          copies.map((c) => c.buffer)
        );
      } else {
        try {
          const result = removeClicks(source, rate, {
            tolerance,
            maxMs,
            stereoVinyl,
            popStrength,
            decrackle,
          });
          finishSuccess(
            result.channels,
            result.events.map((c) => c.start),
            result.cracklesFixed ?? 0
          );
        } catch (e) {
          finishError(e);
        }
      }
    }, 160);

    return () => {
      window.clearTimeout(timer);
    };
  }, [tolerance, maxMs, popStrength, decrackle, stereoVinyl, touched, source, n, tooShort, tooLong, rate]);

  // Switch live audition immediately between Clean and Clicks-Only (Diff) without recomputing
  useEffect(() => {
    if (!analysis || analysis.key !== key) return;
    callbacks.current.onStartPreview(buildPreviewChannels(analysis.channels, diffMode), rate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diffMode]);

  const peakCoords = useMemo(() => {
    const ch = source[0];
    if (!ch || !n) {
      return { path: '', bars: [] as Array<{ x: number; y1: number; y2: number }> };
    }
    const mid = ST + SPH / 2;
    const amp = SPH / 2 - 4;
    let d = '';
    const bars: Array<{ x: number; y1: number; y2: number }> = [];
    for (let c = 0; c < SPW; c++) {
      const a = Math.floor((c * n) / SPW);
      const b = Math.max(a + 1, Math.floor(((c + 1) * n) / SPW));
      let lo = 1;
      let hi = -1;
      for (let i = a; i < b; i++) {
        const v = ch[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      const y1 = mid - Math.min(1, hi) * amp;
      const y2 = Math.max(y1 + 1, mid - Math.max(-1, lo) * amp);
      d += `M${SL + c + 0.5} ${y1.toFixed(1)}V${y2.toFixed(1)}`;
      if (c % 2 === 0) bars.push({ x: SL + c, y1, y2 });
    }
    return { path: d, bars };
  }, [source, n]);

  const peaks = peakCoords.path;
  const current = analysis && analysis.key === key ? analysis : null;
  const marks = current
    ? current.marks
        .map((m) => `M${(SL + (SPW * m) / n).toFixed(1)} ${ST}V${ST + SPH}`)
        .join('')
    : '';

  const bloomDataRef = useRef({ bars: peakCoords.bars, marks: current?.marks ?? [] });
  bloomDataRef.current = { bars: peakCoords.bars, marks: current?.marks ?? [] };

  useEffect(() => {
    let frame = 0;
    const draw = (now: number) => {
      const head = headRef.current;
      const pos = audioEngine.getCurrentSample() - range.start;
      const playing = audioEngine.isPlaying && n > 0 && pos >= 0 && pos <= n;
      const hx = SL + (SPW * pos) / Math.max(1, n);
      if (head) {
        if (playing) head.setAttribute('d', `M${hx.toFixed(1)} ${ST}V${ST + SPH}`);
        else head.setAttribute('d', '');
      }
      const glr = gpuRef.current ? bloomRenderer.current : null;
      const glNode = bloomCanvas.current;
      if (glr && glNode) {
        const rect = glNode.getBoundingClientRect();
        const dpr = Math.min(1.5, window.devicePixelRatio || 1);
        const gw = Math.max(1, Math.round(rect.width * dpr));
        const gh = Math.max(1, Math.round(rect.height * dpr));
        if (glNode.width !== gw || glNode.height !== gh) {
          glNode.width = gw;
          glNode.height = gh;
        }
        const sx = gw / SW;
        const sy = gh / SH;
        const { bars, marks: clickMarks } = bloomDataRef.current;
        const cPal = getThemePalette();
        const isFd = cPal.id === 'foundry';
        const isMx = cPal.id === 'matrix';
        const isDef = cPal.id === 'default';
        const waveRgb = isFd ? cssColorToRgb01('#d97c38') : isMx ? COL_WAVE_MATRIX : isDef ? COL_WAVE : cssColorToRgb01(cPal.secondary);
        const clickRgb = isFd ? cssColorToRgb01('#ff5a14') : COL_CLICK;
        const headRgb = isFd ? cssColorToRgb01('#ffd878') : isDef || isMx ? COL_HEAD : cssColorToRgb01(cPal.primary);
        glr.beginFrame(gw, gh);
        for (const b of bars) {
          glr.addQuad(
            b.x * sx,
            b.y1 * sy,
            2 * sx,
            Math.max(1, b.y2 - b.y1) * sy,
            waveRgb,
            0.38
          );
        }
        for (const m of clickMarks) {
          const mx = (SL + (SPW * m) / Math.max(1, n)) * sx;
          glr.addLine(mx, ST * sy, mx, (ST + SPH) * sy, 2.2 * sx, clickRgb, 0.9);
          glr.addFlare(mx, (ST + SPH / 2) * sy, 14 * sx, clickRgb, 0.75, 0.85, now * 0.0015);
        }
        if (playing) {
          glr.addLine(hx * sx, ST * sy, hx * sx, (ST + SPH) * sy, 2.5 * sx, headRgb, 0.95);
          glr.addFlare(hx * sx, (ST + SPH / 2) * sy, 18 * sx, headRgb, 0.85, 0.7, now * 0.002);
        }
        glr.endFrame(1.65, 2);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [n, range.start]);

  const count = current?.marks.length ?? 0;
  const cracklesFixed = current?.cracklesFixed ?? 0;
  const canApply = !!current && (count > 0 || cracklesFixed > 0) && !busy && !applying;

  const apply = () => {
    if (!current || !canApply) return;
    setApplying(true);
    try {
      callbacks.current.onApply(
        current.channels.map((s, i) => {
          const full = new Float32Array(doc.channels[i] ?? doc.channels[0]);
          full.set(s, range.start);
          return full;
        }),
        T('Z-Pop/Clic', 'Z-Pop/Click')
      );
    } catch (e) {
      setError(String(e));
      setApplying(false);
    }
  };

  const status = tooShort
    ? T(
        'Sélection trop courte : il faut au moins 4000 échantillons, soit environ 0,1 s.',
        'Selection too short: at least 4000 samples are needed, about 0.1 s.'
      )
    : tooLong
    ? T(
        `Durée trop longue : {max} s au maximum. Sélectionnez une portion plus courte.`,
        `Selection too long: {max} s maximum. Select a shorter portion.`,
        { max: MAX_SECONDS }
      )
    : !touched
    ? T(
        'Choisissez un profil vinyle ou ajustez les réglages pour lancer l’analyse.',
        'Choose a level or adjust the settings to start detection.'
      )
    : busy || !current
    ? T('Analyse et reconstruction LSAR en cours…', 'Analyzing…')
    : count === 0 && cracklesFixed === 0
    ? T(
        'Aucun clic ni crépitement repéré à ce niveau. Choisissez un profil plus sensible.',
        'No click or crackle found at this level. Try a stronger preset.'
      )
    : `${tx('{n} clic/pop réparé', '{n} click/pop repaired', lang, { n: count })}${
        cracklesFixed > 0
          ? ` + ${tx('{n} micro-crépitements', '{n} micro-crackles', lang, { n: fmt.format(cracklesFixed) })}`
          : ''
      }.${
        diffMode
          ? ` (${T('Écoute des bruits retirés seuls', 'Listening to removed noise only')})`
          : ` ${T('Lancez la lecture pour écouter.', 'Start playback to hear the repair.')}`
      }`;

  return (
    <div className="zonyx-advanced-backdrop">
      <EffectPanel
        className="zonyx-advanced zonyx-legacy zonyx-denoiser"
        minWidth={780}
        minHeight={500}
        role="dialog"
        aria-modal="false"
        aria-labelledby="declick-title"
      >
        <header>
          <h2 id="declick-title">{T('Z-Pop/Clic', 'Z-Pop/Click')}</h2>
          <button type="button" aria-label={T('Fermer', 'Close')} onClick={p.onClose}>
            ×
          </button>
        </header>
        <main>
          <fieldset className="zonyx-effect-body" disabled={applying}>
            <div className="zonyx-dn">
              <div className="zonyx-dn-scope-wrap">
                <svg
                  className="zonyx-dn-scope"
                  viewBox={`0 0 ${SW} ${SH}`}
                  role="img"
                  aria-label={T(
                    'Forme d’onde de la sélection, avec les clics repérés en rouge',
                    'Waveform of the selection, with detected clicks in red'
                  )}
                >
                  {(() => {
                    const cPal = getThemePalette();
                    const isFd = cPal.id === 'foundry';
                    return (
                      <>
                        <rect
                          x={SL}
                          y={ST}
                          width={SPW}
                          height={SPH}
                          fill="var(--wave-bg)"
                          stroke={isFd ? '#525a69' : cPal.secondary}
                        />
                        <path
                          d={peaks}
                          fill="none"
                          stroke={isFd ? '#d97c38' : cPal.secondary}
                          strokeWidth="1"
                        />
                        <path d={marks} fill="none" stroke={isFd ? '#ff5a14' : '#ff5555'} strokeWidth="2" />
                        <path ref={headRef} fill="none" stroke={isFd ? '#ffd878' : cPal.primary} strokeWidth="2" />
                      </>
                    );
                  })()}
                </svg>
                {gpuActive && (
                  <canvas ref={bloomCanvas} className="zonyx-scope-bloom" aria-hidden="true" />
                )}
              </div>
              <div className="zonyx-dn-legend">
                <span className="source">
                  <i />
                  {T('Sélection', 'Selection')}
                </span>
                <span>
                  <i style={{ background: getThemePalette().id === 'foundry' ? '#ff6a1a' : '#ff5555' }} />
                  {T('Clic repéré', 'Click found')}
                </span>
              </div>
              <div
                className="zonyx-mode"
                role="group"
                aria-label={T('Profil de restauration vinyle', 'Vinyl restoration preset')}
              >
                {LEVELS.map((preset) => (
                  <button
                    type="button"
                    key={preset.nameFr}
                    title={`${fmt.format(preset.tolerance)} % · ${preset.maxMs} ms · Pops ${preset.popStrength}% · De-Crackle ${preset.decrackle}%`}
                    aria-pressed={
                      touched &&
                      tolerance === preset.tolerance &&
                      maxMs === preset.maxMs &&
                      popStrength === preset.popStrength &&
                      decrackle === preset.decrackle
                    }
                    onClick={() => {
                      setTouched(true);
                      setTolerance(preset.tolerance);
                      setMaxMs(preset.maxMs);
                      setPopStrength(preset.popStrength);
                      setDecrackle(preset.decrackle);
                    }}
                  >
                    {T(preset.nameFr, preset.nameEn)}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
                {doc.channels.length >= 2 && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stereoVinyl}
                      style={{ accentColor: getThemePalette().primary }}
                      onChange={(e) => {
                        setTouched(true);
                        setStereoVinyl(e.target.checked);
                      }}
                    />
                    <span>
                      {T('Détection stéréo vinyle (protège kicks & snares)', 'Stereo vinyl correlation (protects drums)')}
                    </span>
                  </label>
                )}
                <button
                  type="button"
                  aria-pressed={diffMode}
                  disabled={!current}
                  onClick={() => setDiffMode((v) => !v)}
                  style={{
                    padding: '4px 10px',
                    fontSize: '11.5px',
                    borderColor: diffMode ? getThemePalette().primary : undefined,
                    color: diffMode ? getThemePalette().primary : undefined,
                  }}
                  title={T(
                    'N’écouter que les clics, pops et crépitements retirés (si vous entendez de la musique, baissez la sensibilité)',
                    'Listen only to removed clicks, pops and crackle (if you hear music, lower sensitivity)'
                  )}
                >
                  {diffMode
                    ? T('Diff : Clics retirés seuls (actif)', 'Diff: Removed noise only (on)')
                    : T('Écouter les clics retirés (Diff)', 'Audition removed clicks (Diff)')}
                </button>
              </div>
              <div className="zonyx-dn-row">
                <div className="zonyx-dn-profile" data-ready={count > 0 || cracklesFixed > 0}>
                  <strong>{T('Restauration vinyle LSAR', 'LSAR Vinyl Restoration')}</strong>
                  <span role="status">{status}</span>
                </div>
                <div title={T('Sensibilité de détection des clics : plus basse = plus de clics corrigés', 'Click detection sensitivity: lower = more clicks repaired')}>
                  <EffectParameter
                    label={T('Tolérance', 'Tolerance')}
                    value={tolerance}
                    initial={1000}
                    spec={{ min: 100, max: 5000, step: 49, fine: 4.9, digits: 0, logarithmic: true }}
                    unit="%"
                    onChange={(v) => {
                      setTouched(true);
                      setTolerance(v);
                    }}
                  />
                </div>
                <div title={T('Durée maximale d’un défaut impulsionnel à reconstruire (1 à 25 ms)', 'Maximum duration of an impulse defect to reconstruct (1 to 25 ms)')}>
                  <EffectParameter
                    label={T('Taille max', 'Max size')}
                    value={maxMs}
                    initial={6}
                    spec={{ min: 1, max: 25, step: 1, fine: 0.5, digits: 0 }}
                    unit="ms"
                    onChange={(v) => {
                      setTouched(true);
                      setMaxMs(v);
                    }}
                  />
                </div>
                <div title={T('Intensité de réduction des gros pops et rayures profondes', 'Reduction strength for heavy pops and deep scratches')}>
                  <EffectParameter
                    label={T('Pops / Rayures', 'Pops / Scratches')}
                    value={popStrength}
                    initial={25}
                    spec={{ min: 0, max: 100, step: 5, fine: 1, digits: 0 }}
                    unit="%"
                    onChange={(v) => {
                      setTouched(true);
                      setPopStrength(v);
                    }}
                  />
                </div>
                <div title={T('Atténuation des fins craquements de surface (usure vinyle)', 'Fine surface crackle attenuation (vinyl wear)')}>
                  <EffectParameter
                    label={T('Usure (De-Crackle)', 'Wear (De-Crackle)')}
                    value={decrackle}
                    initial={15}
                    spec={{ min: 0, max: 100, step: 5, fine: 1, digits: 0 }}
                    unit="%"
                    onChange={(v) => {
                      setTouched(true);
                      setDecrackle(v);
                    }}
                  />
                </div>
              </div>
              {error && <p role="alert">{error}</p>}
            </div>
          </fieldset>
        </main>
        <footer>
          <span role="status">{applying ? T('Application…', 'Applying…') : ''}</span>
          <button type="button" onClick={p.onClose}>
            {T('Annuler', 'Cancel')}
          </button>
          <button type="button" onClick={apply} disabled={!canApply}>
            {T('Appliquer', 'Apply')}
          </button>
        </footer>
      </EffectPanel>
    </div>
  );
}