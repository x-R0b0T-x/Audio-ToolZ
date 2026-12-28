import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getThemePalette } from '../utils/themePalette';
import {
  DEFAULT_BASS_CONTROL_PARAMS,
  DEFAULT_MAXIMIZER_PARAMS,
  DEFAULT_UNLIMITER_PARAMS,
  processBassControl,
  processMaximizer,
  processUnlimiter,
  type BassControlParams,
  type MaximizerIrcMode,
  type MaximizerParams,
  type SoftClipMode,
  type UnlimiterParams,
} from '../audio/ozoneModulesDsp';
import {
  hydrateRackParams,
  syncRackManagedSlot,
  type RackManagedBinding,
} from '../audio/rackManagedBinding';
import { audioEngine } from '../audio/engine';
import {
  createVisualLoop,
  readVisualQualityMode,
  resolveVisualQualityBudget,
} from '../utils/visualQuality';
import { KnobTicks } from './KnobTicks';
import { useControlActivity } from '../utils/useControlActivity';
import type { AudioDocument } from '../audio/types';
import { useI18n } from '../i18n';
import { tx } from '../i18n/uiStrings';

export type NativeOzoneModuleId = 'maximizer' | 'bass-control' | 'unlimiter';

export function isNativeOzoneModule(effect: string | null | undefined): effect is NativeOzoneModuleId {
  return effect === 'maximizer' || effect === 'bass-control' || effect === 'unlimiter';
}

/**
 * Extrait une fenêtre bornée (max 1.5 s) au centre du morceau pour calculer
 * rapidement les courbes d'affichage en mode temps réel `rackManaged`
 * sans jamais bloquer le thread principal sur un morceau complet.
 */
function sliceVisualWindow(channels: Float32Array[], sampleRate: number, maxSec = 1.5): Float32Array[] {
  const len = channels[0]?.length ?? 0;
  const maxSamples = Math.max(2048, Math.floor(sampleRate * maxSec));
  if (len <= maxSamples) return channels;
  const start = Math.max(0, Math.floor((len - maxSamples) * 0.5));
  const end = start + maxSamples;
  return channels.map((ch) => ch.subarray(start, end));
}

/* ==========================================================================
   OZONE RING DIAL (AUDIO TOOLZ VIOLET / NEON GREEN / WHITE)
   ========================================================================== */

interface RingDialProps {
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  label?: string;
  format: (v: number) => string;
  onChange: (v: number) => void;
  size?: number;
  bipolar?: boolean;
  accent?: 'violet' | 'green';
  disabled?: boolean;
}

function OzoneRingDial({
  value,
  min,
  max,
  defaultValue,
  label,
  format,
  onChange,
  size = 76,
  disabled = false,
}: RingDialProps) {
  const dragRef = useRef<{ y: number; x: number; v: number } | null>(null);
  const activity = useControlActivity();
  const span = max - min || 1;
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const frac = (clamp(value) - min) / span;
  const angle = -135 + frac * 270;
  const ticks = size >= 80 ? 15 : 11;

  return (
    <div className={`zm-oz-dial-wrap${disabled ? ' is-disabled' : ''}`}>
      <div
        className={`zonyx-knob zm-studio-knob${activity.active ? ' is-adjusting' : ''}${disabled ? ' is-disabled' : ''}`}
        style={{ width: size, height: size }}
      >
        <div
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={label ?? 'Dial'}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={format(value)}
          aria-disabled={disabled}
          className="zm-oz-dial"
          style={{ width: size, height: size, touchAction: 'none', cursor: disabled ? 'default' : 'ns-resize' }}
          onPointerDown={(e) => {
            if (disabled || e.button !== 0) return;
            e.preventDefault();
            e.currentTarget.focus();
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = { y: e.clientY, x: e.clientX, v: value };
            activity.begin();
          }}
          onPointerMove={(e) => {
            const d = dragRef.current;
            if (!d) return;
            const delta = (d.y - e.clientY) + (e.clientX - d.x) * 0.45;
            const sens = e.shiftKey ? 620 : 140;
            onChange(clamp(d.v + (delta / sens) * span));
          }}
          onPointerUp={() => {
            dragRef.current = null;
            activity.end();
          }}
          onPointerCancel={() => {
            dragRef.current = null;
            activity.end();
          }}
          onLostPointerCapture={() => {
            dragRef.current = null;
            activity.end();
          }}
          onDoubleClick={() => {
            if (!disabled) {
              activity.pulse();
              onChange(defaultValue);
            }
          }}
          onWheel={(e) => {
            if (disabled) return;
            e.preventDefault();
            activity.pulse();
            const step = span / (e.shiftKey ? 120 : 36);
            onChange(clamp(value - Math.sign(e.deltaY) * step));
          }}
          onKeyDown={(e) => {
            if (disabled) return;
            const step = span / (e.shiftKey ? 100 : 20);
            if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
              e.preventDefault();
              activity.pulse();
              onChange(clamp(value + step));
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
              e.preventDefault();
              activity.pulse();
              onChange(clamp(value - step));
            } else if (e.key === 'Home') {
              e.preventDefault();
              activity.pulse();
              onChange(defaultValue);
            }
          }}
        >
          <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
            <KnobTicks fraction={frac} count={ticks} center={32} inner={25} outer={30} />
            <circle cx="32" cy="32" r="20" fill={getThemePalette().knobRim} stroke={getThemePalette().knobStroke} strokeWidth="1.8" />
            <circle cx="32" cy="32" r="16.5" fill={getThemePalette().knobBody} stroke={getThemePalette().knobStroke} strokeWidth="1" />
            <line
              x1="32"
              y1="20"
              x2="32"
              y2="12.5"
              stroke={getThemePalette().isLight ? getThemePalette().primary : '#ffffff'}
              strokeWidth="3"
              strokeLinecap="round"
              transform={`rotate(${angle} 32 32)`}
            />
          </svg>
        </div>
      </div>
      {label && <span className="zm-oz-dial-lbl">{label}</span>}
      <span className="zm-oz-dial-val">{format(value)}</span>
    </div>
  );
}

/* ==========================================================================
   1. Z-MAXIMIZER VIEW
   ========================================================================== */

function MaximizerModuleView({
  doc,
  en,
  onPreview,
  rackManaged,
}: {
  doc: AudioDocument;
  en: boolean;
  onPreview: (channels: Float32Array[], sampleRate: number) => void;
  rackManaged?: RackManagedBinding;
}) {
  const { lang } = useI18n();
  const [params, setParams] = useState<MaximizerParams>(() =>
    hydrateRackParams(
      DEFAULT_MAXIMIZER_PARAMS as unknown as Record<string, unknown>,
      rackManaged?.initialParams
    ) as unknown as MaximizerParams
  );
  const rackSyncReadyRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const patch = (p: Partial<MaximizerParams>) => setParams((prev) => ({ ...prev, ...p }));

  // En mode rackManaged, pousser uniquement les modifications utilisateur vers le Worklet du rack
  useEffect(() => {
    if (!rackManaged) return;
    if (!rackSyncReadyRef.current) {
      rackSyncReadyRef.current = true;
      return;
    }
    syncRackManagedSlot(rackManaged, params as unknown as Record<string, unknown>);
  }, [rackManaged, params]);

  const visualChannels = useMemo(
    () => (rackManaged ? sliceVisualWindow(doc.channels, doc.sampleRate) : doc.channels),
    [rackManaged, doc.channels, doc.sampleRate]
  );

  const result = useMemo(
    () => processMaximizer(visualChannels, doc.sampleRate, params),
    [visualChannels, doc.sampleRate, params]
  );

  useEffect(() => {
    if (rackManaged) return;
    const id = window.setTimeout(() => {
      onPreview(result.channels, doc.sampleRate);
    }, 45);
    return () => window.clearTimeout(id);
  }, [rackManaged, result.channels, doc.sampleRate]);

  // Draw Gain Reduction + Output Waveform canvas (défilement temps réel 60 FPS en lecture)
  const resultRef = useRef(result);
  resultRef.current = result;
  const paramsRef = useRef(params);
  paramsRef.current = params;

  useEffect(() => {
    const HIST = 180;
    const waveHist = new Float32Array(HIST);
    const grHist = new Float32Array(HIST);
    let head = 0;
    let liveFilled = false;

    const renderFrame = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(100, Math.round(rect.width));
      const h = Math.max(80, Math.round(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (audioEngine.isPlaying) {
        const live = audioEngine.readLiveMeters();
        const peak = Math.max(live.leftPeak, live.rightPeak);
        const p = paramsRef.current;
        const ceilLin = 10 ** (p.ceilingDb / 20);
        const gainLin = 10 ** (p.gainDb / 20);
        const driven = peak * gainLin;
        const grNorm = driven > ceilLin ? Math.min(1, (driven - ceilLin) / Math.max(0.1, driven)) : 0;
        waveHist[head] = Math.min(1, peak);
        grHist[head] = grNorm;
        head = (head + 1) % HIST;
        liveFilled = true;
      }

      const maxPal = getThemePalette();
      ctx.fillStyle = maxPal.id === 'default' ? '#080513' : maxPal.scopeBgDark;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = maxPal.id === 'default' ? 'rgba(179, 77, 255, 0.14)' : maxPal.scopeGridMinor;
      ctx.lineWidth = 1;
      for (let i = 1; i < 6; i++) {
        const y = (h * i) / 6;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      const res = resultRef.current;
      const useLive = audioEngine.isPlaying || liveFilled;
      const n = useLive ? HIST : res.waveTrace.length;
      if (n > 1) {
        const getW = (i: number) => (useLive ? waveHist[(head + i) % HIST] : res.waveTrace[i]);
        const getGr = (i: number) => (useLive ? grHist[(head + i) % HIST] : res.grTrace[i]);

        const gradW = ctx.createLinearGradient(0, h, 0, 0);
        gradW.addColorStop(0, maxPal.id === 'default' ? 'rgba(179, 77, 255, 0.08)' : `rgba(${maxPal.secondaryRgb}, 0.10)`);
        gradW.addColorStop(1, maxPal.id === 'default' ? 'rgba(179, 77, 255, 0.42)' : `rgba(${maxPal.secondaryRgb}, 0.46)`);
        ctx.fillStyle = gradW;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let i = 0; i < n; i++) {
          const x = (i / (n - 1)) * w;
          const y = h - getW(i) * h * 0.88;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = maxPal.id === 'default' ? 'rgba(57, 255, 20, 0.14)' : `rgba(${maxPal.primaryRgb}, 0.18)`;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        for (let i = 0; i < n; i++) {
          const x = (i / (n - 1)) * w;
          const y = Math.min(h * 0.78, getGr(i) * h * 1.15);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, 0);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = maxPal.id === 'default' ? maxPal.primary : maxPal.scopePrimary;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const x = (i / (n - 1)) * w;
          const y = Math.min(h * 0.78, getGr(i) * h * 1.15);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    };

    const budget = resolveVisualQualityBudget(readVisualQualityMode(), { gpuCapable: true });
    const loop = createVisualLoop({
      targetFps: budget.targetFps,
      onDraw: renderFrame,
    });
    renderFrame();
    loop.start();
    return () => loop.stop();
  }, []);

  const grPct = Math.min(100, Math.abs(result.maxGrDb) * 8);

  return (
    <div className="zm-oz-mod zm-oz-maximizer">
      <div className="zm-oz-max-top">
        {/* LEFT CONTROL CARD */}
        <div className="zm-oz-card zm-oz-max-left">
          <select
            className="zm-oz-select"
            value={params.mode}
            onChange={(e) => patch({ mode: e.target.value as MaximizerIrcMode })}
            aria-label="IRC Mode"
          >
            <option value="IRC-Transparent">IRC 5 · Transparent</option>
            <option value="IRC-Balanced">IRC 4 · Balanced</option>
            <option value="IRC-Crisp">IRC 3 · Crisp</option>
            <option value="IRC-Pumping">IRC 2 · Pumping</option>
          </select>

          <OzoneRingDial
            value={params.gainDb}
            min={0}
            max={18}
            defaultValue={4.0}
            label="Gain"
            format={(v) => `+${v.toFixed(1)} dB`}
            onChange={(v) => patch({ gainDb: Number(v.toFixed(1)) })}
            size={92}
            accent="green"
          />

          <div className="zm-oz-inline-pair">
            <label className="zm-oz-mini-field">
              <span>{tx('Plafond', 'Ceiling', lang)}</span>
              <input
                type="number"
                min={-6}
                max={0}
                step={0.1}
                value={params.ceilingDb}
                onChange={(e) => patch({ ceilingDb: Math.max(-6, Math.min(0, Number(e.target.value) || 0)) })}
              />
            </label>
            <button
              type="button"
              className={`zm-oz-pill-toggle${params.truePeak ? ' is-on' : ''}`}
              onClick={() => patch({ truePeak: !params.truePeak })}
            >
              True Peak
            </button>
          </div>

          <div className="zm-oz-slider-row">
            <div className="zm-oz-slider-head">
              <span>{tx('Caractère', 'Character', lang)}</span>
              <b>{params.character.toFixed(1)}</b>
            </div>
            <input
              type="range"
              min={0}
              max={10}
              step={0.1}
              value={params.character}
              onChange={(e) => patch({ character: Number(e.target.value) })}
            />
            <div className="zm-oz-slider-ends">
              <span>{tx('Rapide', 'Fast', lang)}</span>
              <span>Transparent</span>
            </div>
          </div>
        </div>

        {/* CENTER GAIN REDUCTION CANVAS + GR METER */}
        <div className="zm-oz-canvas-wrap zm-oz-max-graph">
          <canvas ref={canvasRef} className="zm-oz-canvas" />
          <div className="zm-oz-gr-col" title="Gain Reduction">
            <div className="zm-oz-gr-track">
              <div className="zm-oz-gr-fill" style={{ height: `${grPct}%` }} />
            </div>
            <span className="zm-oz-gr-val">{result.maxGrDb.toFixed(1)}</span>
          </div>
        </div>
      </div>

      {/* BOTTOM STRIP: UPWARD COMPRESS | SOFT CLIP | TRANSIENT EMPHASIS | STEREO INDEPENDENCE */}
      <div className="zm-oz-max-bottom">
        <div className="zm-oz-subcard">
          <span className="zm-oz-sub-title">Upward Compress</span>
          <OzoneRingDial
            value={params.upwardCompressDb}
            min={0}
            max={8}
            defaultValue={1.5}
            format={(v) => `+${v.toFixed(1)} dB`}
            onChange={(v) => patch({ upwardCompressDb: Number(v.toFixed(1)) })}
            size={66}
            accent="violet"
          />
        </div>

        <div className="zm-oz-subcard zm-oz-softclip-card">
          <span className="zm-oz-sub-title">Soft Clip</span>
          <div className="zm-oz-softclip-body">
            <OzoneRingDial
              value={params.softClipPct}
              min={0}
              max={100}
              defaultValue={20}
              format={(v) => `${Math.round(v)}%`}
              onChange={(v) => patch({ softClipPct: Math.round(v) })}
              size={66}
              accent="violet"
            />
            <div className="zm-oz-hml">
              {(['H', 'M', 'L'] as SoftClipMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={params.softClipMode === m ? 'is-on' : undefined}
                  onClick={() => patch({ softClipMode: m })}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="zm-oz-subcard">
          <span className="zm-oz-sub-title">Transient Emphasis</span>
          <OzoneRingDial
            value={params.transientEmphasisPct}
            min={0}
            max={100}
            defaultValue={35}
            format={(v) => `${Math.round(v)}%`}
            onChange={(v) => patch({ transientEmphasisPct: Math.round(v) })}
            size={66}
            accent="green"
          />
        </div>

        <div className="zm-oz-subcard zm-oz-stereo-ind">
          <span className="zm-oz-sub-title">Stereo Independence</span>
          <div className="zm-oz-slider-row">
            <div className="zm-oz-slider-head">
              <span>Transient</span>
              <b>{params.stereoLinkTransient}%</b>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={params.stereoLinkTransient}
              onChange={(e) => patch({ stereoLinkTransient: Number(e.target.value) })}
            />
          </div>
          <div className="zm-oz-slider-row">
            <div className="zm-oz-slider-head">
              <span>Sustain</span>
              <b>{params.stereoLinkSustain}%</b>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={params.stereoLinkSustain}
              onChange={(e) => patch({ stereoLinkSustain: Number(e.target.value) })}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
   2. Z-BASS CONTROL VIEW
   ========================================================================== */

function BassControlModuleView({
  doc,
  en,
  onPreview,
  rackManaged,
}: {
  doc: AudioDocument;
  en: boolean;
  onPreview: (channels: Float32Array[], sampleRate: number) => void;
  rackManaged?: RackManagedBinding;
}) {
  const { lang } = useI18n();
  const [params, setParams] = useState<BassControlParams>(() =>
    hydrateRackParams(
      DEFAULT_BASS_CONTROL_PARAMS as unknown as Record<string, unknown>,
      rackManaged?.initialParams
    ) as unknown as BassControlParams
  );
  const rackSyncReadyRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const patch = (p: Partial<BassControlParams>) => setParams((prev) => ({ ...prev, ...p }));

  useEffect(() => {
    if (!rackManaged) return;
    if (!rackSyncReadyRef.current) {
      rackSyncReadyRef.current = true;
      return;
    }
    syncRackManagedSlot(rackManaged, params as unknown as Record<string, unknown>);
  }, [rackManaged, params]);

  const visualChannels = useMemo(
    () => (rackManaged ? sliceVisualWindow(doc.channels, doc.sampleRate) : doc.channels),
    [rackManaged, doc.channels, doc.sampleRate]
  );

  const result = useMemo(
    () => processBassControl(visualChannels, doc.sampleRate, params),
    [visualChannels, doc.sampleRate, params]
  );

  useEffect(() => {
    if (rackManaged) return;
    const id = window.setTimeout(() => {
      onPreview(result.channels, doc.sampleRate);
    }, 45);
    return () => window.clearTimeout(id);
  }, [rackManaged, result.channels, doc.sampleRate]);

  const bassResultRef = useRef(result);
  bassResultRef.current = result;
  const bassParamsRef = useRef(params);
  bassParamsRef.current = params;

  useEffect(() => {
    const HIST = 220;
    const bassHist = new Float32Array(HIST);
    let head = 0;
    let lpState = 0;
    let liveFilled = false;

    const renderFrame = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(100, Math.round(rect.width));
      const h = Math.max(80, Math.round(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const p = bassParamsRef.current;
      if (audioEngine.isPlaying) {
        const { left: wfL, right: wfR } = audioEngine.readStereoWaveformSnapshots();
        if (wfL && wfL.length > 0) {
          const step = Math.max(1, Math.floor(wfL.length / 6));
          for (let j = 0; j < 6; j++) {
            const idx = Math.min(wfL.length - 1, j * step);
            const mono = wfR ? (wfL[idx] + wfR[idx]) * 0.5 : wfL[idx];
            lpState += (mono - lpState) * 0.18;
            bassHist[head] = lpState;
            head = (head + 1) % HIST;
          }
          liveFilled = true;
        }
      }

      const bassPal = getThemePalette();
      ctx.fillStyle = bassPal.id === 'default' ? '#070412' : bassPal.scopeBgDark;
      ctx.fillRect(0, 0, w, h);

      const midY = h * 0.5;
      const zoom = p.zoomPct / 100;

      ctx.strokeStyle = `rgba(${bassPal.secondaryRgb}, 0.16)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();

      const res = bassResultRef.current;
      const useLive = audioEngine.isPlaying || liveFilled;
      const n = useLive ? HIST : res.bassWave.length;
      ctx.strokeStyle = bassPal.id === 'default' ? bassPal.secondary : bassPal.scopeSecondary;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (i / Math.max(1, n - 1)) * w;
        const val = useLive ? bassHist[(head + i) % HIST] : res.bassWave[i];
        const amp = Math.max(-0.96, Math.min(0.96, val * zoom));
        const y = midY - amp * (h * 0.44);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      if (p.peakEnabled) {
        const peakLin = Math.min(0.95, 10 ** (p.peakThresholdDb / 20) * zoom);
        const dy = peakLin * (h * 0.44);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = bassPal.id === 'default' ? 'rgba(57, 255, 20, 0.72)' : bassPal.scopePrimary;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, midY - dy);
        ctx.lineTo(w, midY - dy);
        ctx.moveTo(0, midY + dy);
        ctx.lineTo(w, midY + dy);
        ctx.stroke();
        ctx.restore();
      }

      if (p.sustainEnabled) {
        const susLin = Math.min(0.9, 10 ** (p.sustainThresholdDb / 20) * zoom);
        const dy = susLin * (h * 0.44);
        ctx.save();
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, midY - dy);
        ctx.lineTo(w, midY - dy);
        ctx.moveTo(0, midY + dy);
        ctx.lineTo(w, midY + dy);
        ctx.stroke();
        ctx.restore();
      }
    };

    const budget = resolveVisualQualityBudget(readVisualQualityMode(), { gpuCapable: true });
    const loop = createVisualLoop({
      targetFps: budget.targetFps,
      onDraw: renderFrame,
    });
    renderFrame();
    loop.start();
    return () => loop.stop();
  }, []);

  return (
    <div className="zm-oz-mod zm-oz-bass">
      {/* TOP BAR: SOLO BASS + CUTOFF HZ + ZOOM */}
      <div className="zm-oz-bass-bar">
        <button
          type="button"
          className={`zm-oz-pill-toggle${params.soloBass ? ' is-on' : ''}`}
          onClick={() => patch({ soloBass: !params.soloBass })}
        >
          S · {tx('Solo Basses', 'Solo Bass', lang)}
        </button>
        <label className="zm-oz-inline-ctrl">
          <span>{tx('Fréquence de coupure', 'Cutoff Frequency', lang)}</span>
          <input
            type="range"
            min={50}
            max={250}
            value={params.cutoffHz}
            onChange={(e) => patch({ cutoffHz: Number(e.target.value) })}
          />
          <b>{params.cutoffHz} Hz</b>
        </label>
        <label className="zm-oz-inline-ctrl">
          <span>Zoom</span>
          <input
            type="range"
            min={100}
            max={400}
            step={25}
            value={params.zoomPct}
            onChange={(e) => patch({ zoomPct: Number(e.target.value) })}
          />
          <b>{params.zoomPct} %</b>
        </label>
      </div>

      {/* MAIN ROW: BALANCE/PUNCH LEFT + PURPLE WAVEFORM CENTER */}
      <div className="zm-oz-bass-body">
        <div className="zm-oz-card zm-oz-bass-left">
          <div className="zm-oz-bass-dial-box">
            <span className="zm-oz-sub-title">Balance</span>
            <div className="zm-oz-slider-ends">
              <span>Light</span>
              <span>Heavy</span>
            </div>
            <OzoneRingDial
              value={params.balanceDb}
              min={-6}
              max={6}
              defaultValue={0}
              bipolar
              format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`}
              onChange={(v) => patch({ balanceDb: Number(v.toFixed(1)) })}
              size={78}
              accent="violet"
            />
          </div>
          <div className="zm-oz-bass-dial-box">
            <span className="zm-oz-sub-title">Punch</span>
            <OzoneRingDial
              value={params.punchDb}
              min={-6}
              max={6}
              defaultValue={2.0}
              bipolar
              format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`}
              onChange={(v) => patch({ punchDb: Number(v.toFixed(1)) })}
              size={78}
              accent="green"
            />
          </div>
        </div>

        <div className="zm-oz-bass-right">
          <div className="zm-oz-canvas-wrap zm-oz-bass-graph">
            <canvas ref={canvasRef} className="zm-oz-canvas" />
          </div>

          {/* BOTTOM: SUSTAIN POWER + PEAK CONTROL */}
          <div className="zm-oz-bass-bottom">
            <div className="zm-oz-subcard zm-oz-bass-sec">
              <div className="zm-oz-sec-head">
                <button
                  type="button"
                  className={`zm-oz-pwr-dot${params.sustainEnabled ? ' is-on' : ''}`}
                  onClick={() => patch({ sustainEnabled: !params.sustainEnabled })}
                  aria-label="Toggle Sustain Power"
                >
                  ⏻
                </button>
                <span className="zm-oz-sub-title">Sustain Power</span>
                <b className="zm-oz-badge-green">+{result.sustainGainDb.toFixed(1)} dB</b>
              </div>
              <div className="zm-oz-bass-sec-grid">
                <div className="zm-oz-bass-sliders">
                  <div className="zm-oz-slider-row">
                    <div className="zm-oz-slider-head">
                      <span>Threshold</span>
                      <b>{params.sustainThresholdDb.toFixed(1)} dB</b>
                    </div>
                    <input
                      type="range"
                      min={-36}
                      max={-4}
                      step={0.5}
                      value={params.sustainThresholdDb}
                      disabled={!params.sustainEnabled}
                      onChange={(e) => patch({ sustainThresholdDb: Number(e.target.value) })}
                    />
                  </div>
                  <div className="zm-oz-slider-row">
                    <div className="zm-oz-slider-ends">
                      <span>Dirty</span>
                      <span>Clean</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={params.sustainTone}
                      disabled={!params.sustainEnabled}
                      onChange={(e) => patch({ sustainTone: Number(e.target.value) })}
                    />
                  </div>
                </div>
                <OzoneRingDial
                  value={params.sustainPct}
                  min={0}
                  max={100}
                  defaultValue={35}
                  disabled={!params.sustainEnabled}
                  format={(v) => `${Math.round(v)}%`}
                  onChange={(v) => patch({ sustainPct: Math.round(v) })}
                  size={62}
                  accent="violet"
                />
              </div>
            </div>

            <div className="zm-oz-subcard zm-oz-bass-sec">
              <div className="zm-oz-sec-head">
                <button
                  type="button"
                  className={`zm-oz-pwr-dot${params.peakEnabled ? ' is-on' : ''}`}
                  onClick={() => patch({ peakEnabled: !params.peakEnabled })}
                  aria-label="Toggle Peak Control"
                >
                  ⏻
                </button>
                <span className="zm-oz-sub-title">Peak Control</span>
                <b className="zm-oz-badge-violet">{result.peakGainDb.toFixed(1)} dB</b>
              </div>
              <div className="zm-oz-bass-sliders">
                <div className="zm-oz-slider-row">
                  <div className="zm-oz-slider-head">
                    <span>Threshold</span>
                    <b>{params.peakThresholdDb.toFixed(1)} dB</b>
                  </div>
                  <input
                    type="range"
                    min={-24}
                    max={0}
                    step={0.5}
                    value={params.peakThresholdDb}
                    disabled={!params.peakEnabled}
                    onChange={(e) => patch({ peakThresholdDb: Number(e.target.value) })}
                  />
                </div>
                <div className="zm-oz-slider-row">
                  <div className="zm-oz-slider-ends">
                    <span>Dirty</span>
                    <span>Clean</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={params.peakTone}
                    disabled={!params.peakEnabled}
                    onChange={(e) => patch({ peakTone: Number(e.target.value) })}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
   3. Z-UNLIMITER VIEW
   ========================================================================== */

function UnlimiterModuleView({
  doc,
  en,
  onPreview,
  rackManaged,
}: {
  doc: AudioDocument;
  en: boolean;
  onPreview: (channels: Float32Array[], sampleRate: number) => void;
  rackManaged?: RackManagedBinding;
}) {
  const { lang } = useI18n();
  const [params, setParams] = useState<UnlimiterParams>(() =>
    hydrateRackParams(
      DEFAULT_UNLIMITER_PARAMS as unknown as Record<string, unknown>,
      rackManaged?.initialParams
    ) as unknown as UnlimiterParams
  );
  const rackSyncReadyRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const patch = (p: Partial<UnlimiterParams>) => setParams((prev) => ({ ...prev, ...p }));

  useEffect(() => {
    if (!rackManaged) return;
    if (!rackSyncReadyRef.current) {
      rackSyncReadyRef.current = true;
      return;
    }
    syncRackManagedSlot(rackManaged, params as unknown as Record<string, unknown>);
  }, [rackManaged, params]);

  const visualChannels = useMemo(
    () => (rackManaged ? sliceVisualWindow(doc.channels, doc.sampleRate) : doc.channels),
    [rackManaged, doc.channels, doc.sampleRate]
  );

  const result = useMemo(
    () => processUnlimiter(visualChannels, doc.sampleRate, params),
    [visualChannels, doc.sampleRate, params]
  );

  useEffect(() => {
    if (rackManaged) return;
    const id = window.setTimeout(() => {
      onPreview(result.channels, doc.sampleRate);
    }, 45);
    return () => window.clearTimeout(id);
  }, [rackManaged, result.channels, doc.sampleRate]);

  const unlimResultRef = useRef(result);
  unlimResultRef.current = result;
  const unlimParamsRef = useRef(params);
  unlimParamsRef.current = params;

  useEffect(() => {
    const HIST = 180;
    const waveHist = new Float32Array(HIST);
    const boostHist = new Float32Array(HIST);
    let head = 0;
    let slowEnv = 0;
    let liveFilled = false;

    const renderFrame = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(100, Math.round(rect.width));
      const h = Math.max(100, Math.round(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const p = unlimParamsRef.current;
      if (audioEngine.isPlaying) {
        const live = audioEngine.readLiveMeters();
        const peak = Math.max(live.leftPeak, live.rightPeak);
        slowEnv += (peak - slowEnv) * 0.15;
        const threshLin = 10 ** (p.thresholdDb / 20);
        const crest = Math.max(0, peak - slowEnv * 0.85);
        const boostDb =
          peak > threshLin ? Math.min(9, crest * (p.amountPct / 100) * 14) : 0;
        waveHist[head] = Math.min(1, peak);
        boostHist[head] = boostDb;
        head = (head + 1) % HIST;
        liveFilled = true;
      }

      const unlimPal = getThemePalette();
      ctx.fillStyle = unlimPal.id === 'default' ? '#070512' : unlimPal.scopeBgDark;
      ctx.fillRect(0, 0, w, h);

      const splitY = h * 0.62;
      const res = unlimResultRef.current;
      const useLive = audioEngine.isPlaying || liveFilled;
      const n = useLive ? HIST : res.boostTrace.length;

      ctx.strokeStyle = `rgba(${unlimPal.secondaryRgb}, 0.16)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, splitY);
      ctx.lineTo(w, splitY);
      ctx.stroke();

      if (n > 1) {
        const getBoost = (i: number) => (useLive ? boostHist[(head + i) % HIST] : res.boostTrace[i]);
        const getWave = (i: number) => (useLive ? waveHist[(head + i) % HIST] : res.waveTrace[i]);

        ctx.strokeStyle = unlimPal.id === 'default' ? unlimPal.primary : unlimPal.scopePrimary;
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const x = (i / (n - 1)) * w;
          const y = splitY - (getBoost(i) / 9) * (splitY - 14);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        const lowH = h - splitY;
        ctx.fillStyle = `rgba(${unlimPal.secondaryRgb}, 0.28)`;
        ctx.beginPath();
        ctx.moveTo(0, splitY);
        for (let i = 0; i < n; i++) {
          const x = (i / (n - 1)) * w;
          const y = splitY + getWave(i) * lowH * 0.92;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, splitY);
        ctx.closePath();
        ctx.fill();

        const threshNorm = 10 ** (p.thresholdDb / 20);
        const ty = splitY + threshNorm * lowH * 0.92;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, ty);
        ctx.lineTo(w, ty);
        ctx.stroke();
      }
    };

    const budget = resolveVisualQualityBudget(readVisualQualityMode(), { gpuCapable: true });
    const loop = createVisualLoop({
      targetFps: budget.targetFps,
      onDraw: renderFrame,
    });
    renderFrame();
    loop.start();
    return () => loop.stop();
  }, []);

  return (
    <div className="zm-oz-mod zm-oz-unlimiter">
      <div className="zm-oz-card zm-oz-unlim-left">
        <OzoneRingDial
          value={params.amountPct}
          min={0}
          max={100}
          defaultValue={65}
          label={tx('Intensité', 'Amount', lang)}
          format={(v) => `${Math.round(v)}%`}
          onChange={(v) => patch({ amountPct: Math.round(v) })}
          size={98}
          accent="green"
        />

        <div className="zm-oz-unlim-gains">
          <OzoneRingDial
            value={params.inputGainDb}
            min={-12}
            max={12}
            defaultValue={0}
            bipolar
            label="Input"
            format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`}
            onChange={(v) => patch({ inputGainDb: Number(v.toFixed(1)) })}
            size={64}
            accent="violet"
          />
          <OzoneRingDial
            value={params.outputGainDb}
            min={-12}
            max={6}
            defaultValue={-2.0}
            bipolar
            label="Output"
            format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`}
            onChange={(v) => patch({ outputGainDb: Number(v.toFixed(1)) })}
            size={64}
            accent="violet"
          />
        </div>

        <div className="zm-oz-slider-row">
          <div className="zm-oz-slider-head">
            <span>Threshold</span>
            <b>{params.thresholdDb.toFixed(1)} dB</b>
          </div>
          <input
            type="range"
            min={-24}
            max={0}
            step={0.5}
            value={params.thresholdDb}
            onChange={(e) => patch({ thresholdDb: Number(e.target.value) })}
          />
        </div>
      </div>

      <div className="zm-oz-canvas-wrap zm-oz-unlim-graph">
        <canvas ref={canvasRef} className="zm-oz-canvas" />
        <div className="zm-oz-boost-badge">
          <b>+{result.maxBoostDb.toFixed(1)}</b>
          <span>dB</span>
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
   DISPATCHER COMPONENT
   ========================================================================== */

export function ZMasteringNativeModule({
  effect,
  document,
  en,
  onPreview,
  rackManaged,
}: {
  effect: NativeOzoneModuleId;
  document: AudioDocument;
  en: boolean;
  onPreview: (channels: Float32Array[], sampleRate: number) => void;
  rackManaged?: RackManagedBinding;
}) {
  const slotKey = rackManaged?.slotUid ?? effect;
  if (effect === 'maximizer') {
    return <MaximizerModuleView key={slotKey} doc={document} en={en} onPreview={onPreview} rackManaged={rackManaged} />;
  }
  if (effect === 'bass-control') {
    return <BassControlModuleView key={slotKey} doc={document} en={en} onPreview={onPreview} rackManaged={rackManaged} />;
  }
  return <UnlimiterModuleView key={slotKey} doc={document} en={en} onPreview={onPreview} rackManaged={rackManaged} />;
}
