import React, { useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine, type PreviewBand } from '../audio/engine';
import type { AudioDocument } from '../audio/types';
import { targetRange } from '../audio/effectsModel.mjs';
import { applySpectralNoiseReduction, captureNoiseProfile, type NoiseProfile } from '../audio/studioDsp';
import { EffectPanel } from './EffectPanel';
import { EffectParameter } from './EffectParameter';
import { BloomSceneRenderer, cssColorToRgb01 } from '../utils/webglBloom';
import { isWebGL2Available, useGpuMode } from '../utils/gpuMode';
import { useTheme } from '../utils/theme';
import { getThemePalette } from '../utils/themePalette';
import { useI18n } from '../i18n';
import { createTx } from '../i18n/uiStrings';
import './denoiser.css';
type Props = {
  document: AudioDocument; profile: NoiseProfile | null; onProfile: (profile: NoiseProfile) => void;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onApply: (channels: Float32Array[], label: string) => void; onClose: () => void;
};
const WINDOW_SECONDS = 30, PAD = 4096;
const SW = 520, SH = 190, SL = 10, ST = 10, SPW = 500, SPH = 170;
const COL_ORIG = cssColorToRgb01('#bd93f9');
const COL_CLEAN = cssColorToRgb01('#39ff14');
const COL_ORIG_MATRIX = cssColorToRgb01('#7dffa0');
export function DenoiserModal(p: Props) {
  const { theme } = useTheme();
  const isMatrix = theme === 'matrix';
  const { lang } = useI18n(), T = createTx(lang);
  const doc = p.document, rate = doc.sampleRate;
  const [reduction, setReduction] = useState(0), [sens, setSens] = useState(20), [touched, setTouched] = useState(false);
  const [profile, setProfile] = useState<NoiseProfile | null>(p.profile), [applying, setApplying] = useState(false), [capturing, setCapturing] = useState(false), [error, setError] = useState('');
  const [gpuEnabled] = useGpuMode();
  const gpuActive = gpuEnabled && isWebGL2Available();
  const gpuRef = useRef(gpuActive); gpuRef.current = gpuActive;
  const range = useMemo(() => { const r = targetRange(doc.selection, doc.channels[0]?.length ?? 0); return { start: r.start, end: r.end }; }, [doc]);
  const source = useMemo(() => doc.channels.map(c => c.subarray(range.start, range.end)), [doc, range]);
  const n = source[0]?.length ?? 0;
  const callbacks = useRef(p); callbacks.current = p;
  const live = useRef({ reduction, sens, profile }); live.current = { reduction, sens, profile };
  const win = useRef({ from: 0, to: 0 });
  const outRef = useRef<SVGPathElement>(null), origRef = useRef<SVGPathElement>(null), hintRef = useRef<SVGTextElement>(null);
  const bloomCanvas = useRef<HTMLCanvasElement | null>(null), bloomRenderer = useRef<BloomSceneRenderer | null>(null);
  const windowAround = () => {
    const at = Math.max(0, Math.min(n, Math.floor(audioEngine.getCurrentSample() - range.start)));
    return { from: Math.max(0, at - Math.round(rate * .25)), to: Math.min(n, at + Math.round(rate * WINDOW_SECONDS)) };
  };
  const render = (from: number, to: number, l: { reduction: number; sens: number; profile: NoiseProfile }) => {
    const lead = Math.max(0, from - PAD), end = Math.min(n, to + PAD);
    const part = applySpectralNoiseReduction(source.map(c => c.subarray(lead, end)), 0, end - lead, l.profile, { reductionDb: l.reduction, sensitivity: l.sens / 100, smoothing: .35 });
    const fade = Math.max(1, Math.min(Math.round(rate * .02), (to - from) >> 1));
    return source.map((c, k) => {
      const o = new Float32Array(c), q = part[k];
      for (let i = from; i < to; i++) {
        let w = 1;
        if (from > 0 && i < from + fade) w = Math.min(w, (i - from) / fade);
        if (to < n && i > to - fade) w = Math.min(w, (to - i) / fade);
        o[i] = c[i] * (1 - w) + q[i - lead] * w;
      }
      return o;
    });
  };
  const push = (from: number, to: number) => {
    const l = live.current;
    if (!n || !l.profile) return;
    try {
      if (l.reduction <= 0) { win.current = { from: 0, to: n }; callbacks.current.onStartPreview(source, rate); return; }
      win.current = { from, to };
      callbacks.current.onStartPreview(render(from, to, { reduction: l.reduction, sens: l.sens, profile: l.profile }), rate);
      setError('');
    } catch (e) { setError(String(e)); }
  };
  useEffect(() => {
    const node = bloomCanvas.current;
    if (!gpuActive || !node) {
      bloomRenderer.current?.dispose();
      bloomRenderer.current = null;
      return;
    }
    try { bloomRenderer.current = new BloomSceneRenderer(node); }
    catch { bloomRenderer.current = null; }
    return () => { bloomRenderer.current?.dispose(); bloomRenderer.current = null; };
  }, [gpuActive]);
  useEffect(() => {
    if (!touched || !profile || !n) return;
    const timer = window.setTimeout(() => { const w = windowAround(); push(w.from, w.to); }, 50);
    return () => window.clearTimeout(timer);
  }, [reduction, sens, profile, touched, source, n]);
  useEffect(() => {
    if (!n) return;
    const timer = window.setInterval(() => {
      const w = win.current;
      if (!audioEngine.isPlaying || !live.current.profile || !live.current.reduction || (w.from <= 0 && w.to >= n)) return;
      const at = audioEngine.getCurrentSample() - range.start, span = w.to - w.from;
      if (span > 0 && (at >= w.from + span * .5 || at < w.from - 1)) { const next = windowAround(); push(next.from, next.to); }
    }, 400);
    return () => window.clearInterval(timer);
  }, [source, n, range.start]);
  useEffect(() => {
    let frame = 0;
    const center = ST + SPH / 2, amp = SPH / 2 - 6;
    const draw = () => {
      const playing = audioEngine.isPlaying, out = outRef.current, orig = origRef.current;
      const glr = gpuRef.current ? bloomRenderer.current : null, glNode = bloomCanvas.current;
      if (out && orig) {
        if (!playing) {
          out.setAttribute('d', ''); orig.setAttribute('d', '');
          glr?.clear();
        } else {
          const snap = audioEngine.readWaveformSnapshot(), m = snap.length;
          let d = '';
          const outPts: Array<{ x: number; y: number }> = [];
          const origPts: Array<{ x: number; y: number }> = [];
          for (let i = 0; i < m; i += 2) {
            const x = SL + SPW * i / (m - 1), y = center - Math.max(-1, Math.min(1, snap[i])) * amp;
            d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
            outPts.push({ x, y });
          }
          out.setAttribute('d', d);
          const pos = Math.floor(audioEngine.getCurrentSample() - range.start), ch = source[0];
          let o = '';
          if (ch && pos >= m && pos <= ch.length) {
            for (let i = 0; i < m; i += 2) {
              const x = SL + SPW * i / (m - 1), y = center - Math.max(-1, Math.min(1, ch[pos - m + i] ?? 0)) * amp;
              o += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
              origPts.push({ x, y });
            }
          }
          orig.setAttribute('d', o);
          if (glr && glNode) {
            const rect = glNode.getBoundingClientRect(), dpr = Math.min(1.5, window.devicePixelRatio || 1);
            const gw = Math.max(1, Math.round(rect.width * dpr)), gh = Math.max(1, Math.round(rect.height * dpr));
            if (glNode.width !== gw || glNode.height !== gh) { glNode.width = gw; glNode.height = gh; }
            const sx = gw / SW, sy = gh / SH;
            const pal = getThemePalette();
            const isFoundry = pal.id === 'foundry';
            const isDefault = pal.id === 'default';
            const isMatrix = pal.id === 'matrix';
            const origCol = isDefault ? COL_ORIG : isMatrix ? COL_ORIG_MATRIX : isFoundry ? cssColorToRgb01('#c8b69e') : cssColorToRgb01(pal.secondary);
            const cleanCol = isDefault || isMatrix ? COL_CLEAN : isFoundry ? cssColorToRgb01('#ff8c24') : cssColorToRgb01(pal.primary);
            glr.beginFrame(gw, gh);
            if (origPts.length >= 2) glr.addPolyline(origPts.map(pt => ({ x: pt.x * sx, y: pt.y * sy })), 2.1 * sx, origCol, 0.72);
            if (outPts.length >= 2) glr.addPolyline(outPts.map(pt => ({ x: pt.x * sx, y: pt.y * sy })), 2.8 * sx, cleanCol, 0.95);
            glr.endFrame(1.75, 2);
          }
        }
      }
      hintRef.current?.setAttribute('fill-opacity', playing ? '0' : '.7');
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [source, range.start]);
  const capture = () => {
    if (!n || capturing) return;
    setCapturing(true); setError('');
    window.setTimeout(() => {
      try { const next = captureNoiseProfile(source, rate, 0, n); callbacks.current.onProfile(next); setProfile(next); }
      catch (e) { setError(String(e)); }
      setCapturing(false);
    }, 30);
  };
  const canApply = !!profile && touched && reduction > 0 && !applying && !!n;
  const apply = () => {
    if (!canApply) return;
    setApplying(true);
    window.setTimeout(() => {
      try {
        const l = live.current;
        const segment = applySpectralNoiseReduction(source, 0, n, l.profile!, { reductionDb: l.reduction, sensitivity: l.sens / 100, smoothing: .35 });
        callbacks.current.onApply(segment.map((s, i) => { const full = new Float32Array(doc.channels[i] ?? doc.channels[0]); full.set(s, range.start); return full; }), 'Z-Denoiser');
      } catch (e) { setError(String(e)); setApplying(false); }
    }, 40);
  };
  const grid = Array.from({ length: 9 }, (_, i) => `M${SL + (i + 1) * 50} ${ST}V${ST + SPH}`).concat(Array.from({ length: 3 }, (_, j) => `M${SL} ${ST + SPH * (j + 1) / 4}H${SL + SPW}`)).join(' ');
  return <div className="zonyx-advanced-backdrop"><EffectPanel className="zonyx-advanced zonyx-legacy zonyx-denoiser" minWidth={640} minHeight={440} role="dialog" aria-modal="false" aria-labelledby="denoiser-title">
    <header><h2 id="denoiser-title">Z-Denoiser</h2><button type="button" aria-label={T('Fermer', 'Close')} onClick={p.onClose}>×</button></header>
    <main><fieldset className="zonyx-effect-body" disabled={applying}><div className="zonyx-dn">
      <div className="zonyx-dn-scope-wrap">
        <svg className="zonyx-dn-scope" viewBox={`0 0 ${SW} ${SH}`} role="img" aria-label={T('Forme d’onde du son en lecture', 'Waveform of the playing sound')}>
          {(() => {
            const dnPal = getThemePalette();
            const isFd = dnPal.id === 'foundry';
            const rectStroke = isFd ? '#525a69' : dnPal.secondary;
            const origStroke = isFd ? '#c8b69e' : dnPal.secondary;
            const cleanStroke = isFd ? '#ff8c24' : dnPal.primary;
            return (
              <>
                <rect x={SL} y={ST} width={SPW} height={SPH} fill="var(--wave-bg)" stroke={rectStroke} />
                <path d={grid} fill="none" stroke={dnPal.gridMajor} strokeWidth="1" />
                <path ref={origRef} fill="none" stroke={origStroke} strokeOpacity=".75" strokeWidth="1.4" strokeLinejoin="round" />
                <path ref={outRef} fill="none" stroke={cleanStroke} strokeWidth="2" strokeLinejoin="round" style={{ filter: `drop-shadow(0 0 3px ${cleanStroke})` }} />
                <text ref={hintRef} x={SL + SPW / 2} y={ST + SPH / 2 + 4} fill={dnPal.axisText} fillOpacity=".85" fontSize="13" textAnchor="middle">{T('Lancez la lecture pour voir l’onde', 'Start playback to see the waveform')}</text>
              </>
            );
          })()}
        </svg>
        {gpuActive && <canvas ref={bloomCanvas} className="zonyx-scope-bloom" aria-hidden="true" />}
      </div>
      <div className="zonyx-dn-legend"><span className="clean"><i />{T('Son nettoyé', 'Cleaned sound')}</span><span className="source"><i />{T('Son d’origine', 'Original sound')}</span></div>
      <div className="zonyx-dn-row">
        <div className="zonyx-dn-profile" data-ready={!!profile}>
          <strong>{profile ? T('Profil de bruit actif', 'Noise profile active') : T('Aucun profil de bruit', 'No noise profile')}</strong>
          <span>{profile ? T('Le profil reste en mémoire pour les prochains traitements.', 'The profile stays in memory for upcoming processing.') : T('Sélectionnez un passage de bruit seul dans la piste avant d’ouvrir l’effet : le profil est calculé sur cette sélection.', 'Select a noise-only passage in the track before opening the effect: the profile is computed from that selection.')}</span>
          <button type="button" disabled={!n || capturing} aria-busy={capturing} onClick={capture}>{capturing ? T('Analyse…', 'Analyzing…') : profile ? T('Recapturer le profil', 'Recapture profile') : T('Capturer le profil', 'Capture profile')}</button>
        </div>
        <EffectParameter label={T('Atténuation', 'Reduction')} value={reduction} initial={0} spec={{ min: 0, max: 36, step: 1, fine: .1, digits: 0 }} unit="dB" onChange={v => { setTouched(true); setReduction(v); }} />
        <EffectParameter label={T('Sensibilité', 'Sensitivity')} value={sens} initial={20} spec={{ min: 20, max: 300, step: 5, fine: 1, digits: 0 }} unit="%" onChange={v => { setTouched(true); setSens(v); }} />
      </div>
      {error && <p role="alert">{error}</p>}
    </div></fieldset></main>
    <footer><span role="status">{applying ? T('Application…', 'Applying…') : ''}</span><button type="button" onClick={p.onClose}>{T('Annuler', 'Cancel')}</button><button type="button" onClick={apply} disabled={!canApply}>{T('Appliquer', 'Apply')}</button></footer>
  </EffectPanel></div>;
}
