import {signedDb} from '../utils/presentationFormat';
import { tx } from '../i18n/uiStrings';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine } from '../audio/engine';
import { bandsDefault, colors, clamp, response, CEILING_RANGE, type Band, type Dynamics, type Trace } from '../audio/advancedDsp';
import { SourceSpectrum } from './effectUiMath';
import { EffectWaveHistory } from './effectWaveHistory';
import {hasGain} from '../audio/effectsModel.mjs';
import {widthFromWheel,canDragBand} from '../utils/eqGestures.mjs';
import { BloomSceneRenderer, cssColorToRgb01, type Rgb01 } from '../utils/webglBloom';
import { isWebGL2Available, useGpuMode } from '../utils/gpuMode';
import { useTheme } from '../utils/theme';
import { getThemePalette, useThemePalette } from '../utils/themePalette';
import { useI18n } from '../i18n';
type Props = { scroll?:number; eq: boolean; bands: Band[]; source: Float32Array[]; fullSource?: Float32Array[]; selectionStart?: number; output: Float32Array[] | null; rate: number; params: Dynamics; trace: Trace | null; highlightedBand?: number | null; onBandHover?: (i: number | null) => void; onBandChange: (i: number, patch: Partial<Band>) => void };
/* Le graphique de l'égaliseur est dessiné en pixels réels (aucune déformation) :
   les points restent ronds et les textes gardent leurs proportions à toute taille de fenêtre. */
const MARGIN = { l: 50, r: 20, t: 16, b: 34 };
type Size = { w: number; h: number };
const geometry = (s: Size, max: number) => {
  const w = Math.max(1, s.w - MARGIN.l - MARGIN.r), h = Math.max(1, s.h - MARGIN.t - MARGIN.b), span = Math.log(max / 20);
  return {
    w, h, l: MARGIN.l, t: MARGIN.t,
    fx: (f: number) => MARGIN.l + w * Math.log(f / 20) / span,
    gy: (db: number) => MARGIN.t + h * (18 - db) / 36,
    freqAt: (x: number) => 20 * Math.exp(span * (x - MARGIN.l) / w),
    dbAt: (y: number) => 18 - 36 * (y - MARGIN.t) / h,
  };
};
const GRID_FREQUENCIES = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const MATRIX_BAND_COLORS = ['#00ff41', '#3dff70', '#7dffa0', '#b8ff57', '#00e676', '#00c853', '#69f0ae'];
const BAND_RGBS: Rgb01[] = colors.map(c => cssColorToRgb01(c));
const MATRIX_BAND_RGBS: Rgb01[] = MATRIX_BAND_COLORS.map(c => cssColorToRgb01(c));
const COLOR_GAIN = cssColorToRgb01('#ffb45e');
const COLOR_CEIL = cssColorToRgb01('#39ff14');
const COLOR_THRESH = cssColorToRgb01('#66aaff');
const COLOR_OUT = cssColorToRgb01('#c985ff');
const COLOR_OUT_HOT = cssColorToRgb01('#ff9e44');
const COLOR_REDUCTION = cssColorToRgb01('#85eaff');
const MATRIX_COLOR_GAIN = cssColorToRgb01('#b8ff57');
const MATRIX_COLOR_CEIL = cssColorToRgb01('#00ff41');
const MATRIX_COLOR_THRESH = cssColorToRgb01('#00d68f');
const MATRIX_COLOR_OUT = cssColorToRgb01('#00ff41');
const MATRIX_COLOR_OUT_HOT = cssColorToRgb01('#d4ff00');
const MATRIX_COLOR_REDUCTION = cssColorToRgb01('#7dffa0');

type BandColorEntry = { lf: number; rgb: Rgb01 };

const sortBandColorEntries = (bands: Band[], rgbs: Rgb01[]): BandColorEntry[] =>
  bands
    .map((b, i) => ({ lf: Math.log(Math.max(20, b.frequency)), rgb: rgbs[i % rgbs.length] }))
    .sort((a, b) => a.lf - b.lf);

const bandColorAtFreq = (f: number, entries: BandColorEntry[]): Rgb01 => {
  if (!entries.length) return BAND_RGBS[0];
  const lf = Math.log(Math.max(20, f));
  if (lf <= entries[0].lf) return entries[0].rgb;
  const last = entries.length - 1;
  if (lf >= entries[last].lf) return entries[last].rgb;
  for (let i = 0; i < last; i++) {
    const a = entries[i], b = entries[i + 1];
    if (lf >= a.lf && lf <= b.lf) {
      const t = (lf - a.lf) / Math.max(1e-6, b.lf - a.lf);
      return [
        a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t,
        a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t,
        a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t,
      ];
    }
  }
  return entries[0].rgb;
};

const spectrumBandCss = (rgb: Rgb01, level: number) => {
  const boost = 0.28 + 0.92 * Math.pow(clamp(level, 0, 1), 1.35);
  const r = Math.min(255, Math.round(rgb[0] * 255 * boost));
  const g = Math.min(255, Math.round(rgb[1] * 255 * boost));
  const b = Math.min(255, Math.round(rgb[2] * 255 * boost));
  return `rgb(${r},${g},${b})`;
};

type DragState = { pointer: number; band: number; x: number; y: number; sx: number; sy: number; px: number; py: number; axis: null | 'x' | 'y' };
export function DetailedEffectGraph(props: Props) {
  const { theme } = useTheme();
  const { lang } = useI18n(), langRef = useRef(lang); langRef.current = lang;
  const themePalette = useThemePalette();
  const activeColors = themePalette.eqBands;
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), bloomCanvas = useRef<HTMLCanvasElement>(null), bloomRenderer = useRef<BloomSceneRenderer | null>(null), latest = useRef(props); latest.current = props;
  const selectedBand=useRef<number|null>(null),dragging=useRef<DragState|null>(null),[activeBand,setActiveBand]=useState<number|null>(null);
  const [gpuEnabled] = useGpuMode();
  const gpuActive = gpuEnabled && isWebGL2Available();
  const gpuActiveRef = useRef(gpuActive); gpuActiveRef.current = gpuActive;
  const endDrag=(e:React.PointerEvent<HTMLButtonElement>)=>{dragging.current=null;setActiveBand(null);if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);};
  useEffect(()=>{const end=()=>{dragging.current=null;setActiveBand(null);};window.addEventListener('pointerup',end,true);window.addEventListener('pointercancel',end,true);window.addEventListener('blur',end);return()=>{window.removeEventListener('pointerup',end,true);window.removeEventListener('pointercancel',end,true);window.removeEventListener('blur',end);};},[]);
  const speed = useRef(0); speed.current = props.scroll??0;
  const [size, setSize] = useState<Size>({ w: 780, h: 270 }), sizeRef = useRef(size); sizeRef.current = size;
  const max = Math.min(20000, props.rate * .45), geo = geometry(size, max);
  const curve = useMemo(() => {
    const g = geometry(size, max), n = Math.max(120, Math.round(g.w / 2));
    return Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${(g.l + g.w * i / n).toFixed(1)},${clamp(g.gy(response(props.bands, props.rate, 20 * (max / 20) ** (i / n))), g.t, g.t + g.h).toFixed(1)}`).join(' ');
  }, [props.bands, props.rate, max, size]);
  useEffect(() => {
    const node = host.current; if (!node) return;
    const read = () => { const w = Math.max(1, Math.round(node.clientWidth)), h = Math.max(1, Math.round(node.clientHeight)); setSize(old => old.w === w && old.h === h ? old : { w, h }); };
    read(); const observer = new ResizeObserver(read); observer.observe(node); return () => observer.disconnect();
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
    const wheel = (e: WheelEvent) => {
      const point = e.target instanceof Element ? e.target.closest('[data-eq-band]') : null;
      if(!latest.current.eq||!host.current||e.ctrlKey||e.metaKey||e.altKey||host.current.closest('fieldset:disabled,[inert]'))return;
      if(point&&!host.current.contains(point))return;
      const p=latest.current,i=point?Number(point.getAttribute('data-eq-band')):selectedBand.current;if(i===null||!e.deltaY||!p.bands[i])return;
      e.preventDefault();e.stopPropagation(); p.onBandChange(i, { q: widthFromWheel(p.bands[i].q,e.deltaY,e.shiftKey) });
    };
    const node = host.current; node?.addEventListener('wheel', wheel, { passive: false, capture: true }); return () => node?.removeEventListener('wheel', wheel, true);
  }, []);
  useEffect(() => {
    let frame = 0, last = 0, previous: number | null = null, history: EffectWaveHistory | null = null, lastKey = '', smooth = new Float32Array(0);
    const fft = new SourceSpectrum();
    const draw = (now: number) => {
      const dt = last ? Math.min(0.1, Math.max(0.001, (now - last) / 1000)) : 1 / 60;
      last = now;
      const node = canvas.current, ctx = node?.getContext('2d'), p = latest.current;
      if (node && ctx) {
          const r = node.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
          const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
          if (node.width !== w || node.height !== h) { node.width = w; node.height = h; }
          const playing = audioEngine.isPlaying, pos = Math.floor(audioEngine.getCurrentSample());
          const glCanvas = bloomCanvas.current, glr = bloomRenderer.current, useBloom = gpuActiveRef.current && !!glCanvas && !!glr;
          const gDpr = Math.min(1.5, dpr);
          const gw = Math.max(1, Math.round(r.width * gDpr)), gh = Math.max(1, Math.round(r.height * gDpr));
          if (useBloom && (glCanvas.width !== gw || glCanvas.height !== gh)) {
            glCanvas.width = gw;
            glCanvas.height = gh;
          }
          if (p.eq) {
            const specSession = (audioEngine as typeof audioEngine & {effectPreviewSession?:{originalChannels:Float32Array[]}}).effectPreviewSession;
            const specSource = specSession?.originalChannels ?? p.fullSource ?? p.source;
            const specLen = specSource[0]?.length ?? 0;
            let specPos = specSource === p.source ? Math.max(0, pos - (p.selectionStart ?? 0)) : pos;
            specPos = Math.max(Math.min(specLen, fft.size), Math.min(specLen, specPos));
            if (!playing && specLen > 0) {
              const ch0 = specSource[0];
              let hasEnergy = false;
              for (let k = Math.max(0, specPos - fft.size); k < specPos; k += 64) {
                if (Math.abs(ch0[k] ?? 0) > 1e-4) { hasEnergy = true; break; }
              }
              if (!hasEnergy) {
                for (let k = 0; k < specLen; k += 256) {
                  if (Math.abs(ch0[k] ?? 0) > 0.015) {
                    specPos = Math.min(specLen, Math.max(fft.size, k + Math.floor(fft.size / 2)));
                    break;
                  }
                }
              }
            }
            const top = Math.min(20000, p.rate * .45), g = geometry(sizeRef.current, top);
            const isMatrix = document.documentElement.getAttribute('data-theme') === 'matrix';
            const bandSig = p.bands.map(b => `${b.frequency.toFixed(1)},${b.gainDb.toFixed(2)},${b.q.toFixed(2)},${b.type ?? 'peaking'},${b.order ?? 2}`).join(';');
            const key = `${specPos}|${w}|${h}|${g.w}|${g.h}|${bandSig}|${useBloom ? 1 : 0}|${getThemePalette().id}`;
            if (playing || key !== lastKey) {
              lastKey = key;
              ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, r.width, r.height);
              const bins = fft.read(specSource, specPos), columns = Math.max(1, Math.floor(g.w * dpr)), colWidth = g.w / columns, base = g.t + g.h;
              if (smooth.length !== columns) smooth = new Float32Array(columns);
              const level = new Float32Array(columns);
              const palEq = getThemePalette();
              const rgbs = palEq.eqBands.map(c => cssColorToRgb01(c));
              const colColors: Rgb01[] = new Array(columns);
              const sortedEntries = sortBandColorEntries(p.bands, rgbs);
              const fallDecay = Math.exp(-dt / 0.12);
              for (let x = 0; x < columns; x++) {
                const f = 20 * (top / 20) ** ((x + .5) / columns), bin = clamp(f * fft.size / p.rate, 0, bins.length - 2), k = Math.floor(bin), fraction = bin - k;
                const amplitude = bins[k] * (1 - fraction) + bins[k + 1] * fraction;
                const v = clamp((20 * Math.log10(Math.max(1e-6, amplitude)) + 84) / 84, 0, 1);
                smooth[x] = v >= smooth[x] ? v : v + (smooth[x] - v) * fallDecay; level[x] = smooth[x];
                const colRgb = bandColorAtFreq(f, sortedEntries);
                colColors[x] = colRgb;
                ctx.fillStyle = spectrumBandCss(colRgb, level[x]);
                ctx.fillRect(g.l + x * colWidth, base - level[x] * g.h, colWidth + .35, level[x] * g.h);
              }
              ctx.beginPath(); ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
              for (let x = 0; x < columns; x++) { const px = g.l + (x + .5) * colWidth, py = base - level[x] * g.h; if (x) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
              ctx.stroke();

              if (useBloom && glr) {
                glr.beginFrame(gw, gh);
                // Live spectrum glow only (the EQ response curve stays plain white, uncolored and unlit)
                const step = Math.max(1, Math.floor(columns / 160));
                const specPts: Array<{ x: number; y: number; color: Rgb01; alpha: number }> = [];
                for (let x = 0; x < columns; x += step) {
                  const lv = level[x];
                  const px = (g.l + (x + 0.5) * colWidth) * gDpr;
                  const barH = lv * g.h * gDpr;
                  const py = base * gDpr - barH;
                  const rgb = colColors[x];
                  if (lv > 0.04) {
                    glr.addQuad(px - 0.5 * colWidth * step * gDpr, py, Math.max(2 * gDpr, colWidth * step * gDpr), barH, rgb, Math.min(0.45, lv * 0.42));
                  }
                  specPts.push({ x: px, y: py, color: rgb, alpha: Math.min(0.9, 0.16 + lv * 0.78) });
                }
                if (specPts.length >= 2) glr.addPolyline(specPts, 2.0 * gDpr, rgbs[0], 0.75);
                glr.endFrame(1.55, 2);
              }
            }
          } else {
            const session=(audioEngine as typeof audioEngine & {effectPreviewSession?:{start:number;segmentLength:number;originalLoop:boolean;previewChannels:Float32Array[]}}).effectPreviewSession;
            const output=session?.previewChannels??p.output,length=output?.[0]?.length??0;
            if(output&&length){const channels=Math.min(2,output.length);
              if(!history||history.rate!==p.rate||history.channels!==channels){history=new EffectWaveHistory(p.rate,channels);previous=null;}
              const append=(start:number,count:number)=>{const take=Math.min(Math.max(0,count),history!.capacity,dt>.5?Math.round(p.rate*.25):history!.capacity);history!.append(output,start+count-take,take,p.trace?.reduction,p.trace?.hop??256,session?.start??0);};
              if(playing){if(previous===null){const n=Math.min(pos,Math.round(p.rate/30));append(pos-n,n);}else if(pos>=previous)append(previous,pos-previous);else if(session?.originalLoop&&dt<.5){append(previous,session.start+session.segmentLength-previous);append(session.start,pos-session.start);}else history=new EffectWaveHistory(p.rate,channels);previous=pos;}else{if(previous!==null&&pos>previous)append(previous,pos-previous);previous=null;}
            }
            const isMatrix = document.documentElement.getAttribute('data-theme') === 'matrix';
            const cOut = isMatrix ? MATRIX_COLOR_OUT : COLOR_OUT;
            const cOutHot = isMatrix ? MATRIX_COLOR_OUT_HOT : COLOR_OUT_HOT;
            const cRed = isMatrix ? MATRIX_COLOR_REDUCTION : COLOR_REDUCTION;
            const cGain = isMatrix ? MATRIX_COLOR_GAIN : COLOR_GAIN;
            const cCeil = isMatrix ? MATRIX_COLOR_CEIL : COLOR_CEIL;
            const cThresh = isMatrix ? MATRIX_COLOR_THRESH : COLOR_THRESH;
            ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,r.width,r.height);
            const l=48,t=40,pw=Math.max(1,r.width-l-12),ph=Math.max(1,r.height-t-24),y=(db:number)=>t+clamp((CEILING_RANGE.max-db)/(CEILING_RANGE.max-CEILING_RANGE.min),0,1)*ph,span=6/2**speed.current;
            ctx.font='12px system-ui';ctx.fillStyle='#fff';
            [12,9,6,3,0,-3,-6,-9,-12,-15,-18].forEach(db=>{const py=y(db);ctx.fillStyle='#fff';ctx.fillText(signedDb(db,0),5,py+4);ctx.fillStyle='#ffffff18';ctx.fillRect(l,py,pw,1);});
            const bloomOutPts: Array<{ x: number; y: number; color: Rgb01; alpha: number }> = [];
            const bloomRedPts: Array<{ x: number; y: number }> = [];
            if(history&&history.total){const buckets=Math.max(1,Math.floor(pw*dpr)),data=history.read(span,buckets),width=pw*Math.min(1,data.count/(span*p.rate)),x0=l+pw-width,points:Array<[number,number]>=[];
              ctx.save();ctx.beginPath();ctx.rect(l,t,pw,ph);ctx.clip();
              const bStep = Math.max(1, Math.floor(buckets / 180));
              for(let i=0;i<buckets;i++){let amplitude=0;for(let c=0;c<history.channels;c++){const v=data.peaks[c][i];amplitude=Math.max(amplitude,Math.abs(v.min),Math.abs(v.max));}const a=Math.floor(i*data.count/buckets),b=Math.min(data.count,Math.max(a+1,Math.floor((i+1)*data.count/buckets)));let tone=0,n=0,reduction=0;for(let s=a;s<b;s++){tone+=data.tones[s];n++;reduction=Math.max(reduction,data.reductions[s]);}
                const dbOut = 20*Math.log10(Math.max(1e-6,amplitude)), py=y(dbOut),x=x0+i/buckets*width;ctx.fillStyle=isMatrix?`hsl(135 85% ${Math.max(24,tone/Math.max(1,n))}%)`:`hsl(273 80% ${Math.max(24,tone/Math.max(1,n))}%)`;ctx.fillRect(x,py,Math.max(1/dpr,width/buckets),Math.max(0,y(-60)-py));points.push([x,y(-reduction)]);
                if (useBloom && i % bStep === 0) {
                  const hot = clamp((dbOut + 6) / 12, 0, 1);
                  bloomOutPts.push({
                    x: x * gDpr,
                    y: clamp(py, t, t + ph) * gDpr,
                    color: [
                      cOut[0] + (cOutHot[0] - cOut[0]) * hot,
                      cOut[1] + (cOutHot[1] - cOut[1]) * hot,
                      cOut[2] + (cOutHot[2] - cOut[2]) * hot,
                    ],
                    alpha: 0.72,
                  });
                  bloomRedPts.push({ x: x * gDpr, y: clamp(y(-reduction), t, t + ph) * gDpr });
                }
              }
              const palL = getThemePalette();
              if(points.length){ctx.beginPath();ctx.moveTo(points[0][0],y(0));points.forEach(([x,py])=>ctx.lineTo(x,py));ctx.lineTo(points[points.length-1][0],y(0));ctx.closePath();ctx.fillStyle=palL.id==='default'?'#8ceeff28':`rgba(${palL.tertiaryRgb},0.16)`;ctx.fill();ctx.beginPath();points.forEach(([x,py],i)=>i?ctx.lineTo(x,py):ctx.moveTo(x,py));ctx.strokeStyle=palL.id==='default'?'#b9f7ff':palL.tertiary;ctx.lineWidth=1.7;ctx.stroke();}ctx.restore();
            }
            const palLine = getThemePalette();
            const gainLineCol = palLine.id==='default'?'#ffb45e':palLine.secondary;
            const ceilLineCol = palLine.id==='default'?'#39ff14':palLine.primary;
            const redTextCol = palLine.id==='default'?'#b9f7ff':palLine.tertiary;
            const axisTextCol = palLine.id==='default'?'#fff':palLine.textPrimary;
            const line=(db:number,color:string)=>{ctx.fillStyle=color;ctx.fillRect(l,y(db),pw,1.5);};line(p.params.input,gainLineCol);line(clamp(p.params.ceiling,CEILING_RANGE.min,CEILING_RANGE.max),ceilLineCol);
            ctx.fillStyle=gainLineCol;ctx.fillText(`Gain ${signedDb(p.params.input,1)} dB`,l+3,15);ctx.fillStyle=ceilLineCol;ctx.textAlign='right';ctx.fillText(`${langRef.current==='fr'?'Plafond':'Ceiling'} ${signedDb(p.params.ceiling,1)} dB`,l+pw,15);ctx.textAlign='left';ctx.fillStyle=redTextCol;ctx.fillText(langRef.current==='fr'?'Réduction de gain':'Gain reduction',l+3,31);ctx.fillStyle=axisTextCol;ctx.fillText(`−${span.toFixed(2)} s`,l,r.height-5);ctx.fillText('0 s',l+pw-20,r.height-5);

            if (useBloom && glr) {
              glr.beginFrame(gw, gh);
              if (bloomOutPts.length >= 2) glr.addPolyline(bloomOutPts, 2.8 * gDpr, cOut, 0.85);
              if (bloomRedPts.length >= 2) glr.addPolyline(bloomRedPts, 2.4 * gDpr, cRed, 0.9);
              const inY = y(p.params.input);
              if (inY >= t && inY <= t + ph) glr.addLine(l * gDpr, inY * gDpr, (l + pw) * gDpr, inY * gDpr, 2.2 * gDpr, cGain, 0.85);
              const ceilY = y(clamp(p.params.ceiling, CEILING_RANGE.min, CEILING_RANGE.max));
              if (ceilY >= t && ceilY <= t + ph) glr.addLine(l * gDpr, ceilY * gDpr, (l + pw) * gDpr, ceilY * gDpr, 2.4 * gDpr, cCeil, 0.95);
              if (p.params.mode === 'compressor') {
                const thY = y(p.params.threshold);
                if (thY >= t && thY <= t + ph) glr.addLine(l * gDpr, thY * gDpr, (l + pw) * gDpr, thY * gDpr, 2.2 * gDpr, cThresh, 0.85);
              }
              glr.endFrame(1.65, 2);
            }
          }
        }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw); return () => cancelAnimationFrame(frame);
  }, []);
  return <div className="zonyx-graph-block"><div ref={host} className="zonyx-graph detailed"><canvas ref={canvas} aria-hidden="true"/>{gpuActive && <canvas ref={bloomCanvas} aria-hidden="true" style={{ pointerEvents: 'none' }}/>}
    {props.eq ? <svg width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`} aria-label={tx("Spectre et réponse de l’égaliseur", "Equalizer spectrum and response", lang)}>{[-18,-12,-6,0,6,12,18].map(db => <g key={db}><line x1={geo.l} x2={geo.l+geo.w} y1={geo.gy(db)} y2={geo.gy(db)} stroke={db===0?'#ffffff40':'#ffffff22'}/><text x={geo.l-9} y={geo.gy(db)+4.5} textAnchor="end">{signedDb(db,0)}</text></g>)}{GRID_FREQUENCIES.filter(f=>f<=max).map(f=><g key={f}><line x1={geo.fx(f)} x2={geo.fx(f)} y1={geo.t} y2={geo.t+geo.h} stroke="#ffffff15"/><text x={geo.fx(f)} y={geo.t+geo.h+21} textAnchor="middle">{f>=1000?`${f/1000}k`:f}</text></g>)}<path d={curve} fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round"/></svg> : <span className="zonyx-graph-caption">{props.params.mode === 'limiter' ? (tx("Plafond", "Ceiling", lang)) : (tx("Seuil", "Threshold", lang))} {signedDb(props.params.mode === 'limiter' ? props.params.ceiling : props.params.threshold,1)} dBFS</span>}
    {props.eq && props.bands.map((b,i)=><button type="button" key={i} data-eq-band={i} data-band-lit={props.highlightedBand===i?'true':undefined} data-dragging={activeBand===i?'true':undefined} onFocus={()=>{selectedBand.current=i;}} onPointerEnter={()=>props.onBandHover?.(i)} onPointerLeave={()=>props.onBandHover?.(null)} className="zonyx-eq-point" style={{left:geo.fx(b.frequency),top:geo.gy(hasGain(b)?b.gainDb:0),borderColor:activeColors[i],...(themePalette.id!=='default'?({'--zonyx-point-color':activeColors[i]} as React.CSSProperties):{})}} aria-label={lang==='fr'?`Bande ${i+1}, ${Math.round(b.frequency)} Hz, ${signedDb(b.gainDb,1)} dB, largeur Q ${b.q}`:`Band ${i+1}, ${Math.round(b.frequency)} Hz, ${signedDb(b.gainDb,1)} dB, Q width ${b.q}`}
      onPointerDown={e=>{if(e.button===0){e.preventDefault();selectedBand.current=i;setActiveBand(i);const g=geometry(sizeRef.current,max);dragging.current={pointer:e.pointerId,band:i,x:e.clientX,y:e.clientY,sx:e.clientX,sy:e.clientY,px:g.fx(b.frequency),py:g.gy(hasGain(b)?b.gainDb:0),axis:null};e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);}}}
      onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
      onPointerMove={e=>{const d=dragging.current;if(!d||d.band!==i||!canDragBand(e.pointerId,d.pointer,e.buttons,e.currentTarget.hasPointerCapture(e.pointerId)))return;const g=geometry(sizeRef.current,max);let dx=e.clientX-d.x,dy=e.clientY-d.y;d.x=e.clientX;d.y=e.clientY;if(e.altKey){if(d.axis===null){const ax=Math.abs(e.clientX-d.sx),ay=Math.abs(e.clientY-d.sy);if(ax+ay>=4)d.axis=ax>=ay?'x':'y';}if(d.axis==='x')dy=0;else if(d.axis==='y')dx=0;else{dx=0;dy=0;}}else d.axis=null;const k=e.shiftKey?.1:1;d.px=clamp(d.px+dx*k,g.l,g.l+g.w);d.py=clamp(d.py+dy*k,g.t,g.t+g.h);let f=g.freqAt(d.px),db=g.dbAt(d.py);if(e.ctrlKey){const grid=GRID_FREQUENCIES.filter(v=>v<=max);f=grid.reduce((a,v)=>Math.abs(Math.log(v/f))<Math.abs(Math.log(a/f))?v:a,grid[0]);db=Math.round(db/3)*3;}props.onBandChange(i,{frequency:clamp(Number(f.toFixed(e.shiftKey?1:0)),20,max),gainDb:hasGain(b)?Number(clamp(db,-18,18).toFixed(e.shiftKey?2:1)):b.gainDb});}}
      onDoubleClick={e=>{e.preventDefault();e.stopPropagation();const initial=bandsDefault(props.rate)[i];if(initial)props.onBandChange(i,{frequency:initial.frequency,gainDb:initial.gainDb,q:initial.q});}}
      onKeyDown={e=>{if(!e.isTrusted){e.preventDefault();e.stopPropagation();return;}if(e.key==='Home'){e.preventDefault();props.onBandChange(i,bandsDefault(props.rate)[i]);}else if(['ArrowUp','ArrowDown'].includes(e.key)&&hasGain(b)){e.preventDefault();props.onBandChange(i,{gainDb:Number(clamp(b.gainDb+(e.key==='ArrowUp'?1:-1)*(e.shiftKey ? .1 : .5),-18,18).toFixed(1))});}else if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();const step=e.shiftKey?1.002:1.02;props.onBandChange(i,{frequency:Math.round(clamp(b.frequency*(e.key==='ArrowRight'?step:1/step),20,max))});}}}>{i+1}</button>)}
    </div></div>;
}
