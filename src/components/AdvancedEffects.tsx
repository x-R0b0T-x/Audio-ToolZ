import {DynamicsPeakGraph, type DynamicsLiveMeterRefs} from './DynamicsPeakGraph';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine, type PreviewBand } from '../audio/engine';
import { attachRackTelemetryListener, hydrateRackParams, syncRackManagedSlot, type RackManagedBinding } from '../audio/rackManagedBinding';
import type { AudioDocument } from '../audio/types';
import {targetRange,hasGain,sections} from '../audio/effectsModel.mjs';
import {formatEqFrequency} from '../utils/effectReview.mjs';
import { bandsDefault, colors, dynamics, equalize, CEILING_RANGE, type Band, type Dynamics, type Trace } from '../audio/advancedDsp';
import { ADVANCED_WORKLET_CODE, ADVANCED_WORKLET_NAME, type DynamicsWorkletPacket } from '../audio/advancedWorklet';
import { EffectPanel } from './EffectPanel';
import { EffectGain, EffectParameter } from './EffectParameter';
import { DetailedEffectGraph } from './DetailedEffectGraph';
import {FilterShape} from './FilterShape';
import { useEffectPower } from '../utils/effectPower';
import { useControlActivity } from '../utils/useControlActivity';
import { useTheme } from '../utils/theme';
import { useThemePalette } from '../utils/themePalette';
import { useI18n } from '../i18n';
import { createTx } from '../i18n/uiStrings';
import './advancedEffects.css';
const MATRIX_BAND_COLORS = ['#00ff41', '#3dff70', '#7dffa0', '#b8ff57', '#00e676', '#00c853', '#69f0ae'];
const neutralDynamics=(mode:Dynamics['mode']):Dynamics=>({mode,input:0,ceiling:0,threshold:0,ratio:1,knee:0,attack:0,release:10,makeup:0});

/** Petit potard de fréquence coloré sans crans : arc coloré qui suit la position + cran rotatif. */
function EqBandFreqKnob({
  value,
  initial,
  min,
  max,
  color,
  label,
  onChange,
}: {
  value: number;
  initial: number;
  min: number;
  max: number;
  color: string;
  label: string;
  onChange: (hz: number) => void;
}) {
  const drag = useRef<{ x: number; y: number; frac: number } | null>(null);
  const activity = useControlActivity();
  const pal = useThemePalette();
  const safeMin = Math.max(20, min);
  const safeMax = Math.max(safeMin + 1, max);
  const clamped = Math.max(safeMin, Math.min(safeMax, value));
  const frac = Math.log(clamped / safeMin) / Math.log(safeMax / safeMin);
  const setFrac = (f: number) => {
    const cf = Math.max(0, Math.min(1, f));
    onChange(Math.round(safeMin * (safeMax / safeMin) ** cf));
  };

  const cx = 24;
  const cy = 24;
  const rArc = 19;
  const startDeg = 135;
  const sweepDeg = 270;
  const polar = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return { x: cx + rArc * Math.cos(rad), y: cy + rArc * Math.sin(rad) };
  };
  const arc = (d0: number, d1: number) => {
    if (d1 - d0 < 0.8) return '';
    const p0 = polar(d0);
    const p1 = polar(d1);
    const large = d1 - d0 > 180 ? 1 : 0;
    return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${rArc} ${rArc} 0 ${large} 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  };
  const trackD = arc(startDeg, startDeg + sweepDeg);
  const activeD = arc(startDeg, startDeg + frac * sweepDeg);
  const angle = -135 + frac * 270;

  return (
    <button
      type="button"
      role="slider"
      className={`zonyx-eq-freq-arc-btn${activity.active ? ' is-adjusting' : ''}`}
      aria-label={label}
      aria-valuemin={safeMin}
      aria-valuemax={safeMax}
      aria-valuenow={Math.round(clamped)}
      aria-valuetext={`${Math.round(clamped)} Hz`}
      title={`${label}: ${Math.round(clamped)} Hz`}
      onDoubleClick={() => {
        activity.pulse();
        onChange(initial);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, frac };
        activity.begin();
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const delta = (d.y - e.clientY) + (e.clientX - d.x);
        d.x = e.clientX;
        d.y = e.clientY;
        d.frac = Math.max(0, Math.min(1, d.frac + delta / (e.shiftKey ? 900 : 150)));
        setFrac(d.frac);
      }}
      onPointerUp={() => {
        drag.current = null;
        activity.end();
      }}
      onPointerCancel={() => {
        drag.current = null;
        activity.end();
      }}
      onLostPointerCapture={() => {
        drag.current = null;
        activity.end();
      }}
      onWheel={(e) => {
        e.preventDefault();
        activity.pulse();
        const step = e.shiftKey ? 0.005 : 0.025;
        setFrac(frac + (e.deltaY < 0 ? step : -step));
      }}
      onKeyDown={(e) => {
        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        activity.pulse();
        if (e.key === 'Home') onChange(initial);
        else if (e.key === 'End') onChange(safeMax);
        else {
          const step = e.shiftKey ? 0.005 : 0.025;
          setFrac(frac + (['ArrowUp', 'ArrowRight'].includes(e.key) ? step : -step));
        }
      }}
    >
      <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
        <path d={trackD} fill="none" stroke={pal.isLight ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.16)'} strokeWidth="3.2" strokeLinecap="round" />
        {activeD && (
          <path
            d={activeD}
            fill="none"
            stroke={color}
            strokeWidth="3.4"
            strokeLinecap="round"
          />
        )}
        <circle cx={cx} cy={cy} r="13.5" fill={pal.id === 'default' ? '#231736' : pal.knobRim} stroke={pal.id === 'default' ? 'rgba(255,255,255,0.22)' : pal.border} strokeWidth="1.2" />
        <line
          x1={cx}
          y1={cy - 4}
          x2={cx}
          y2={cy - 11.5}
          stroke={pal.id === 'default' ? '#ffffff' : pal.textPrimary}
          strokeWidth="2.8"
          strokeLinecap="round"
          transform={`rotate(${angle} ${cx} ${cy})`}
        />
      </svg>
    </button>
  );
}
type Props = {
  document: AudioDocument; effect: 'eq' | 'filter' | 'compressor'; onClose: () => void;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onApply: (channels: Float32Array[], label: string) => void;
  rackManaged?: RackManagedBinding;
};
export function AdvancedEffects(props: Props) {
  const { theme } = useTheme();
  const { lang } = useI18n(), T = createTx(lang);
  const activeColors = useThemePalette().eqBands;
  const power = useEffectPower();
  const doc = props.document, eq = props.effect === 'eq';
  const range=useMemo(()=>{const r=targetRange(doc.selection,doc.channels[0]?.length??0);return {startSample:r.start,endSample:r.end};},[doc]);
  const source = useMemo(() => doc.channels.map(ch => ch.subarray(range.startSample, range.endSample)), [doc, range]);
  const total = source[0]?.length ?? 0;
  const [bands, setBands] = useState<Band[]>(() => {
    const incoming = props.rackManaged?.initialParams?.bands;
    return Array.isArray(incoming) && incoming.length > 0
      ? (incoming as Band[]).map((b) => ({ ...b }))
      : bandsDefault(doc.sampleRate);
  });
  const [frequencyBand,setFrequencyBand]=useState<number|null>(null);
  const [selectedBand, setSelectedBand] = useState<number>(0);
  const [litBand, setLitBand] = useState<number | null>(null);
  const maxFreq = Math.max(1000, Math.floor(doc.sampleRate * 0.45));
  const defaultBands = useMemo(() => bandsDefault(doc.sampleRate), [doc.sampleRate]);
  const dynMeterRefs = useRef<DynamicsLiveMeterRefs>({
    inVal: null,
    inBar: null,
    outVal: null,
    outBar: null,
    grVal: null,
    grBar: null,
  });
  const [params, setParams] = useState<Dynamics>(() =>
    hydrateRackParams(
      neutralDynamics(props.effect === 'compressor' ? 'compressor' : 'limiter'),
      props.rackManaged?.initialParams
    )
  );
  const rackSyncReadyRef = useRef(false);
  const [scroll,setScroll]=useState(0);
  const [applying, setApplying] = useState(false), [error, setError] = useState('');
  const [workletFallback, setWorkletFallback] = useState(false);
  const [output, setOutput] = useState<Float32Array[] | null>(null), [trace, setTrace] = useState<Trace | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const applyWorkerRef = useRef<Worker | null>(null);
  const liveDynamicsQueueRef = useRef<DynamicsWorkletPacket[]>([]);
  const latestDynamicsPacketRef = useRef<DynamicsWorkletPacket | null>(null);
  const live = useRef({ eq, bands, params, powerOn: power.on, sampleRate: doc.sampleRate });
  live.current = { eq, bands, params, powerOn: power.on, sampleRate: doc.sampleRate };
  const callbacks = useRef(props); callbacks.current = props;
  const label = eq ? T('Z-Égaliseur', 'Z-Equalizer') : params.mode === 'limiter' ? T('Limiteur', 'Limiter') : T('Compresseur', 'Compressor');
  const commit = useRef((channels: Float32Array[]) => { void channels; });
  commit.current = channels => {
    if (!callbacks.current.rackManaged) {
      audioEngine.setLiveInsert(null);
      if (workletRef.current) {
        try { workletRef.current.port.postMessage({ dispose: true }); } catch { /* closed */ }
        workletRef.current.port.onmessage = null;
        workletRef.current = null;
      }
    }
    callbacks.current.onApply(channels.map((segment, i) => {
      const full = new Float32Array(doc.channels[i]); full.set(segment, range.startSample); return full;
    }), label);
  };
  const postLiveParams = (node: AudioWorkletNode) => {
    const l = live.current;
    if (l.eq) {
      const flat = l.bands.flatMap((b) => sections(b, l.sampleRate));
      node.port.postMessage({ kind: 'eq', sections: flat, bypass: !l.powerOn });
    } else {
      node.port.postMessage({ kind: 'dynamics', params: l.params, bypass: !l.powerOn });
    }
  };
  // Mount real-time AudioWorkletNode directly into audioEngine (~2.6 ms latency, zero buffer swaps)
  useEffect(() => {
    if (props.rackManaged) {
      const detach = attachRackTelemetryListener(props.rackManaged, (event: MessageEvent<DynamicsWorkletPacket>) => {
        const pkt = event.data;
        if (!pkt || typeof pkt.seconds !== 'number') return;
        latestDynamicsPacketRef.current = pkt;
        const q = liveDynamicsQueueRef.current;
        q.push(pkt);
        if (q.length > 64) q.splice(0, q.length - 64);
      });
      return () => {
        detach();
        liveDynamicsQueueRef.current.length = 0;
        latestDynamicsPacketRef.current = null;
      };
    }
    if (!total) return;
    let cancelled = false;
    let localNode: AudioWorkletNode | null = null;
    const mountWorklet = async () => {
      const node = await audioEngine.createWorkletNode(ADVANCED_WORKLET_NAME, ADVANCED_WORKLET_CODE, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
      });
      if (cancelled) {
        if (node) {
          try { node.port.postMessage({ dispose: true }); } catch { /* ignore */ }
          try { node.disconnect(); } catch { /* ignore */ }
        }
        return;
      }
      if (!node) {
        setWorkletFallback(true);
        return;
      }
      localNode = node;
      workletRef.current = node;
      node.port.onmessage = (event: MessageEvent<DynamicsWorkletPacket>) => {
        const pkt = event.data;
        if (!pkt || typeof pkt.seconds !== 'number') return;
        latestDynamicsPacketRef.current = pkt;
        const q = liveDynamicsQueueRef.current;
        q.push(pkt);
        if (q.length > 64) q.splice(0, q.length - 64);
      };
      postLiveParams(node);
      audioEngine.setLiveInsert(node);
    };
    void mountWorklet();
    return () => {
      cancelled = true;
      audioEngine.setLiveInsert(null);
      if (localNode) {
        localNode.port.onmessage = null;
        try { localNode.port.postMessage({ dispose: true }); } catch { /* ignore */ }
        try { localNode.disconnect(); } catch { /* ignore */ }
      }
      if (workletRef.current === localNode) workletRef.current = null;
      if (applyWorkerRef.current) {
        applyWorkerRef.current.terminate();
        applyWorkerRef.current = null;
      }
      liveDynamicsQueueRef.current.length = 0;
      latestDynamicsPacketRef.current = null;
    };
  }, [total, props.rackManaged]);
  // Zero-delay live parameter push straight to AudioWorklet (~2.6 ms response)
  useEffect(() => {
    if (props.rackManaged) {
      if (!rackSyncReadyRef.current) {
        rackSyncReadyRef.current = true;
        return;
      }
      const payload = eq
        ? { bands, sections: bands.flatMap((b) => sections(b, doc.sampleRate)) }
        : { ...params };
      syncRackManagedSlot(props.rackManaged, payload);
      return;
    }
    const node = workletRef.current;
    if (node) {
      postLiveParams(node);
      return;
    }
    if (!workletFallback || !total) return;
    const timer = window.setTimeout(() => {
      try {
        if (!power.on) {
          setOutput(source);
          setTrace(null);
          callbacks.current.onStartPreview(source, doc.sampleRate);
        } else if (eq) {
          const ch = equalize(source, doc.sampleRate, bands);
          setOutput(ch);
          setTrace(null);
          callbacks.current.onStartPreview(ch, doc.sampleRate);
        } else {
          const res = dynamics(source, doc.sampleRate, params);
          setOutput(res.channels);
          setTrace(res.trace);
          callbacks.current.onStartPreview(res.channels, doc.sampleRate);
        }
      } catch (e) {
        setError(String(e));
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [eq, bands, params, power.on, workletFallback, total, source, doc.sampleRate]);
  const update = (i: number, patch: Partial<Band>) => {
    setSelectedBand(i);
    if (patch.frequency !== undefined) setFrequencyBand(i);
    setBands(old => old.map((b, j) => j === i ? { ...b, ...patch } : b));
  };
  const apply = () => {
    if (applying || !total || error) return;
    setApplying(true);
    setError('');
    try {
      const w = new Worker(new URL('../audio/advanced.worker.ts', import.meta.url), { type: 'module' });
      applyWorkerRef.current = w;
      const copy = source.map(ch => new Float32Array(ch));
      w.postMessage({ kind: 'init', channels: copy, rate: doc.sampleRate }, copy.map(ch => ch.buffer));
      w.onmessage = (e: MessageEvent<{ channels?: Float32Array[]; error?: string }>) => {
        w.terminate();
        if (applyWorkerRef.current === w) applyWorkerRef.current = null;
        if (e.data.error || !e.data.channels) {
          setError(e.data.error ?? T('Échec du traitement audio.', 'Audio processing failed.'));
          setApplying(false);
          return;
        }
        setApplying(false);
        commit.current(e.data.channels);
      };
      w.onerror = () => {
        w.terminate();
        if (applyWorkerRef.current === w) applyWorkerRef.current = null;
        try {
          const l = live.current;
          commit.current(l.eq ? equalize(source, doc.sampleRate, l.bands) : dynamics(source, doc.sampleRate, l.params).channels);
        } catch (err) {
          setError(String(err));
          setApplying(false);
        }
      };
      const l = live.current;
      w.postMessage(l.eq ? { kind: 'eq', id: 1, bands: l.bands, from: 0, to: total } : { kind: 'dynamics', id: 1, params: l.params, from: 0, to: total });
    } catch {
      try {
        const l = live.current;
        commit.current(l.eq ? equalize(source, doc.sampleRate, l.bands) : dynamics(source, doc.sampleRate, l.params).channels);
      } catch (e) {
        setError(String(e));
        setApplying(false);
      }
    }
  };
  const control = (key: keyof Omit<Dynamics, 'mode'>, caption: string, min: number, max: number, step: number, fine: number, digits: number, unit = '') =>
    <EffectParameter label={caption} value={params[key]} initial={neutralDynamics(params.mode)[key]} spec={{ min, max, step, fine, digits }} unit={unit} onChange={value => setParams(old => ({ ...old, [key]: value }))}/>;
  const graph = eq
    ? <DetailedEffectGraph eq={eq} bands={bands} source={source} fullSource={doc.channels} selectionStart={range.startSample} output={output} rate={doc.sampleRate} params={params} trace={trace} scroll={scroll} highlightedBand={litBand} onBandHover={setLitBand} onBandChange={update}/>
    : <DynamicsPeakGraph original={doc.channels} output={output} offset={range.startSample} rate={doc.sampleRate} params={params} trace={trace} scroll={scroll} liveQueueRef={liveDynamicsQueueRef} meterRefs={dynMeterRefs} onParamsChange={patch => setParams(old => ({ ...old, ...patch }))}/>;
  const activeBandIdx = Math.max(0, Math.min(bands.length - 1, litBand ?? selectedBand));
  const activeBand = bands[activeBandIdx];
  const activeBandDefault = defaultBands[activeBandIdx] ?? defaultBands[0];
  return <div className="zonyx-advanced-backdrop"><EffectPanel className={`zonyx-advanced ${eq ? 'zonyx-equalizer' : `zonyx-dynamics is-mode-${params.mode}`}`} minWidth={eq ? 940 : 780} minHeight={eq ? 600 : 450} role="dialog" aria-modal="false" aria-labelledby="advanced-title">
    <header><h2 id="advanced-title">{eq ? label : 'Z-Limit/Comp'}</h2><button type="button" aria-label={T('Fermer', 'Close')} onClick={props.onClose}>×</button></header>
    <main><fieldset className="zonyx-effect-body" disabled={applying} inert={applying}>
      {eq ? <><div className="zonyx-eq-layout">{graph}<div className="zonyx-eq-rack" role="group" aria-label={T('Sept bandes de l’égaliseur', 'Seven equalizer bands')}>
        {bands.map((b, i) => <div className="zonyx-band" key={i} data-band-lit={litBand === i || selectedBand === i ? 'true' : undefined} style={{ color: activeColors[i], borderColor: activeColors[i] }} role="group" aria-label={T(`Bande ${i + 1} (${Math.round(b.frequency)} Hz)`, `Band ${i + 1} (${Math.round(b.frequency)} Hz)`)} onPointerEnter={() => setLitBand(i)} onPointerLeave={() => setLitBand(cur => cur === i ? null : cur)} onPointerDown={() => { setLitBand(i); setSelectedBand(i); }}>
          <div className="zonyx-band-head">
            <span className="zonyx-band-num" style={{ borderColor: activeColors[i], color: activeColors[i] }}>{i + 1}</span>
            <strong>{b.frequency >= 1000 ? `${(b.frequency / 1000).toFixed(1)} kHz` : `${Math.round(b.frequency)} Hz`}</strong>
          </div>
          <div className="zonyx-filter-type">
            <FilterShape value={b.type??'peaking'} index={i} initial={defaultBands[i]?.type??'peaking'} onChange={type=>update(i,{type})}/>
            <select aria-label={T(`Bande ${i+1} : pente`, `Band ${i+1}: slope`)} disabled={!['highpass','lowpass','lowshelf','highshelf'].includes(b.type??'peaking')} value={b.order??2} onDoubleClick={()=>update(i,{order:defaultBands[i]?.order??2})} onChange={e=>update(i,{order:Number(e.target.value) as Band['order']})}>{[1,2,4,6,8].map(n=><option key={n} value={n}>{n*6} dB/oct{n===1?T(' Douce', ' Gentle'):n>=4?T(' Raide', ' Steep'):''}</option>)}</select>
          </div>
          <EffectGain disabled={!hasGain(b)} label={`${Math.round(b.frequency)} Hz : gain`} value={b.gainDb} onChange={gainDb => update(i, { gainDb })}/>
          <div className="zonyx-band-freq-knob" style={{ '--zonyx-control-color': activeColors[i] } as React.CSSProperties}>
            <EqBandFreqKnob
              value={b.frequency}
              initial={defaultBands[i]?.frequency ?? 1000}
              min={20}
              max={maxFreq}
              color={activeColors[i]}
              label={T(`Bande ${i + 1} : fréquence`, `Band ${i + 1}: frequency`)}
              onChange={(frequency) => update(i, { frequency })}
            />
          </div>
        </div>)}
      </div></div>
      <div className="zonyx-eq-selected-bar" role="region" aria-label={T('Paramètres de la bande sélectionnée', 'Selected band parameters')}>
        <span className="zonyx-eq-sel-pill" style={{ borderColor: activeColors[activeBandIdx], color: activeColors[activeBandIdx] }}>
          {T(`Bande ${activeBandIdx + 1}`, `Band ${activeBandIdx + 1}`)}
        </span>
        <output className="zonyx-hint zonyx-eq-frequency" aria-live="off" aria-label={T('Fréquence de la bande sélectionnée', 'Selected band frequency')}>
          {formatEqFrequency(frequencyBand === null ? activeBand?.frequency ?? null : bands[frequencyBand].frequency)}
        </output>
        <span className="zonyx-eq-sel-stat">
          {T('Gain', 'Gain')}: <b>{activeBand ? `${activeBand.gainDb >= 0 ? '+' : ''}${activeBand.gainDb.toFixed(1)} dB` : '0.0 dB'}</b>
        </span>
        {activeBand && (
          <div className="zonyx-eq-q-inline">
            <EffectParameter
              compact
              label="Q"
              value={activeBand.q}
              initial={activeBandDefault?.q ?? 1}
              spec={{ min: 0.2, max: 12, step: 0.1, fine: 0.02, digits: 2, logarithmic: true }}
              onChange={(q) => update(activeBandIdx, { q })}
            />
          </div>
        )}
      </div></> : <>
        <div className={`zonyx-dyn-hud is-mode-${params.mode}`} role="region" aria-label={T('Mesures temps réel entrée, sortie et réduction de gain', 'Real-time input, output and gain reduction meters')}>
          <span className={`zonyx-dyn-mode-pill is-${params.mode}`}>
            {params.mode === 'limiter'
              ? T('LIMITEUR · Lookahead 5 ms (Crête échantillon)', 'LIMITER · 5 ms Lookahead (Sample Peak)')
              : T('COMPRESSEUR · Courbe dynamique', 'COMPRESSOR · Dynamic Curve')}
          </span>
          <div className="zonyx-dyn-meter-cell">
            <span className="zonyx-dyn-meter-lbl">IN</span>
            <div className="zonyx-dyn-meter-track"><div ref={(el) => { dynMeterRefs.current.inBar = el; }} className="zonyx-dyn-meter-fill is-in" /></div>
            <b ref={(el) => { dynMeterRefs.current.inVal = el; }}>−∞ dBFS</b>
          </div>
          <div className="zonyx-dyn-meter-cell">
            <span className="zonyx-dyn-meter-lbl">OUT</span>
            <div className="zonyx-dyn-meter-track"><div ref={(el) => { dynMeterRefs.current.outBar = el; }} className="zonyx-dyn-meter-fill is-out" /></div>
            <b ref={(el) => { dynMeterRefs.current.outVal = el; }}>−∞ dBFS</b>
          </div>
          <div className="zonyx-dyn-meter-cell">
            <span className="zonyx-dyn-meter-lbl">GR</span>
            <div className="zonyx-dyn-meter-track"><div ref={(el) => { dynMeterRefs.current.grBar = el; }} className="zonyx-dyn-meter-fill is-gr" /></div>
            <b ref={(el) => { dynMeterRefs.current.grVal = el; }}>0.0 dB</b>
          </div>
        </div>
        {graph}<div className="zonyx-dynamics-controls">
          <div className="zonyx-control-group zonyx-mode" role="group" aria-label="Mode" onDoubleClick={() => setParams(old => ({ ...old, mode: props.effect === 'compressor' ? 'compressor' : 'limiter' }))}><span>MODE</span>{(['limiter', 'compressor'] as const).map(mode => <button type="button" key={mode} aria-pressed={params.mode === mode} onClick={() => setParams(old => ({ ...old, mode }))}>{mode === 'limiter' ? 'LIMIT' : 'COMP'}</button>)}</div>
          <div className="zonyx-control-group" role="group" aria-label={T('Niveau', 'Level')}>{control('input', 'Gain', -24, 24, .5, .1, 1, 'dB')}{control('ceiling',T('Plafond', 'Ceiling'),CEILING_RANGE.min,CEILING_RANGE.max,.5,.1,1,'dBFS')}{params.mode==='compressor'&&control('threshold',T('Seuil', 'Threshold'),-60,0,.5,.1,1,'dBFS')}</div>
          {params.mode === 'compressor' && <div className="zonyx-control-group" role="group" aria-label="Compression">{control('ratio', 'Ratio', 1, 20, .5, .1, 1, ':1')}{control('knee', T('Coude', 'Knee'), 0, 24, .5, .1, 1, 'dB')}{control('makeup', T('Compens.', 'Makeup'), -24, 24, .5, .1, 1, 'dB')}</div>}
          <div className="zonyx-control-group" role="group" aria-label={T('Enveloppe', 'Envelope')}>{control('attack', T('Attaque', 'Attack'), 0, 100, 1, .1, 1, 'ms')}{control('release', T('Relâch.', 'Release'), 10, 2000, 20, 1, 0, 'ms')}</div>
          <div className="zonyx-control-group" role="group" aria-label={T('Défilement', 'Scroll')}><EffectParameter label={T('Défilement', 'Scroll')} value={scroll} initial={0} spec={{min:-3,max:3,step:.25,fine:.05,digits:2}} onChange={setScroll}/></div>
        </div><p className="zonyx-hint">{T('Sortie : clair → orange pour les niveaux forts · Réduction de gain : violet · Ligne verte : seuil/plafond en direct · Limiteur sur crêtes d’échantillons, pas true peak', 'Output: bright -> orange for loud levels · Gain reduction: cyan/green · Green line: live threshold/ceiling · Sample-peak limiter, not true peak')}</p>
      </>}
    </fieldset>{error && <p role="alert">{error}</p>}</main>
    <footer><span role="status">{applying ? T('Application…', 'Applying…') : ''}</span><button type="button" onClick={props.onClose}>{T('Annuler', 'Cancel')}</button><button type="button" onClick={apply} disabled={!total || applying || !!error}>{T('Appliquer', 'Apply')}</button></footer>
  </EffectPanel></div>;
}
