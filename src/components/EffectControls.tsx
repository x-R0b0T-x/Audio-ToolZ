import {signedDbLabel} from '../utils/presentationFormat';
import { isPanKnobLabel, tx } from '../i18n/uiStrings';
import React, { useEffect, useRef } from 'react';
import {useControlActivity} from '../utils/useControlActivity';
import './knobStates.css';
import {KnobTicks} from './KnobTicks';
import {PositionLabel} from './PositionLabel';
import {useFineSlider,roundTo} from './useFineSlider';
import { audioEngine } from '../audio/engine';
import { useI18n } from '../i18n';
import { useThemePalette } from '../utils/themePalette';
import type { DelayMode } from '../audio/musicalDelay';

export const EffectMeter: React.FC = () => {
  const { lang } = useI18n(); const langRef = useRef(lang); langRef.current = lang;
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let frame = 0;
    let prevNow = performance.now();
    let lastThemeCheck = -Infinity;
    let themeKey = '';
    const palette = {
      waveBg: '#080a14',
      meterHigh: '#f43f5e',
      meterMid: '#fbbf24',
      meterLow: '#34d399',
      borderSubtle: '#272f54',
      textMuted: '#83cba0',
    };
    const refreshPalette = (now: number) => {
      const root = window.document.documentElement;
      const key = `${root.getAttribute('data-theme') ?? ''}|${root.className}`;
      if (key === themeKey && now - lastThemeCheck < 1000) return;
      themeKey = key;
      lastThemeCheck = now;
      const style = getComputedStyle(root);
      const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
      palette.waveBg = read('--wave-bg', '#080a14');
      palette.meterHigh = read('--meter-high', '#f43f5e');
      palette.meterMid = read('--meter-mid', '#fbbf24');
      palette.meterLow = read('--meter-low', '#34d399');
      palette.borderSubtle = read('--border-subtle', '#272f54');
      palette.textMuted = read('--text-muted', '#83cba0');
    };
    const hold = [0, 0], times = [0, 0];
    const draw = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.001, (now - prevNow) / 1000));
      prevNow = now;
      const canvas = ref.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        const dpr = window.devicePixelRatio || 1;
        if (canvas.width !== Math.round(54 * dpr) || canvas.height !== Math.round(164 * dpr)) {
          canvas.width = Math.round(54 * dpr); canvas.height = Math.round(164 * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        refreshPalette(now);
        ctx.fillStyle = palette.waveBg; ctx.fillRect(0, 0, 54, 164);
        const levels = audioEngine.readLiveMeters();
        [levels.leftPeak, levels.rightPeak].forEach((peak, side) => {
          const db = peak > 1e-5 ? Math.max(-60, 20 * Math.log10(peak)) : -60;
          const value = Math.max(0, Math.min(1, (db + 60) / 60));
          if (value >= hold[side] || now - times[side] > 900) { hold[side] = value; times[side] = now; }
          else hold[side] = Math.max(0, hold[side] - dt * 0.9);
          const x = 22 + side * 13;
          for (let i = 0; i < 18; i++) {
            ctx.globalAlpha = i < Math.round(value * 18) ? 1 : 0.4;
            ctx.fillStyle = i < Math.round(value * 18)
              ? i / 18 > 0.85 ? palette.meterHigh : i / 18 > 0.65 ? palette.meterMid : palette.meterLow
              : palette.borderSubtle;
            ctx.fillRect(x, 143 - i * 7.6, 9, 6.1);
          }
          ctx.globalAlpha = 1;
          if (hold[side] > 0.02) { ctx.fillStyle = hold[side] > 0.85 ? palette.meterHigh : '#45f882'; ctx.fillRect(x, 149 - hold[side] * 137, 9, 2); }
          ctx.font = '9px monospace'; ctx.fillStyle = palette.textMuted; ctx.fillText(side ? (langRef.current === 'fr' ? 'D' : 'R') : (langRef.current === 'fr' ? 'G' : 'L'), x + 1, 161);
        });
        ctx.font = '8px monospace'; ctx.fillStyle = palette.textMuted;
        [0, -12, -24, -36, -48, -60].forEach((db) => ctx.fillText(String(db), 0, 14 + (-db / 60) * 133));
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={ref} style={{ width: 54, height: 164, flexShrink: 0 }} role="img" aria-label={tx("Niveau de sortie stéréo G/D, de moins 60 à zéro dBFS", "Stereo output level L/R, from minus 60 to zero dBFS", lang)} />;
};
interface FaderProps {
  label: string; detail?: string; value: number; defaultValue: number;
  min: number; max: number; step: number; display: string; onChange: (value: number) => void;
}
export const Fader: React.FC<FaderProps> = (p) => {
  const pal = useThemePalette();
  const fine = p.step / 10, clampValue = (v: number) => Math.max(p.min, Math.min(p.max, v));
  const activity = useControlActivity();
  const slider = useFineSlider({ min: p.min, max: p.max, value: p.value, step: p.step, fineStep: fine, onChange: p.onChange, onStart: activity.begin, onEnd: activity.end });
  return <div className={`flex flex-col items-center gap-2 min-w-0${activity.active ? ' is-adjusting' : ''}`}
    onDoubleClick={(e) => { e.preventDefault(); activity.pulse(); p.onChange(p.defaultValue); }}>
    <span className="text-xs font-semibold">{p.label}</span><span className="text-[10px] text-[var(--text-muted)]">{p.detail || ' '}</span>
    <div className="flex items-center gap-2">
      <div {...slider} style={{ width: 28, height: 144, touchAction: 'none', cursor: 'ns-resize', '--mh-fill': `${Math.max(0, Math.min(100, ((p.value - p.min) / Math.max(1e-6, p.max - p.min)) * 100))}%` } as React.CSSProperties}
        onWheel={(e) => { const d = e.deltaY || e.deltaX; if (!d) return; activity.pulse(); const s = e.shiftKey ? fine : p.step; p.onChange(clampValue(roundTo(p.value + (d < 0 ? s : -s), fine))); }}>
        <input type="range" aria-label={p.label} min={p.min} max={p.max} step={fine} value={p.value}
          data-thumb-active={activity.active ? 'true' : undefined}
          onChange={(e) => { activity.pulse(); p.onChange(Number(e.target.value)); }}
          onKeyDown={(e) => {
            if (!['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].includes(e.key)) return;
            e.preventDefault();
            activity.pulse();
            const s = e.shiftKey ? fine : p.step;
            p.onChange(clampValue(roundTo(p.value + (e.key === 'ArrowUp' || e.key === 'ArrowRight' ? s : -s), fine)));
          }}
          className="studio-fader-vertical cursor-pointer"
          style={{ writingMode: 'vertical-lr', direction: 'rtl', height: 144, width: 28, accentColor: pal.id === 'default' ? '#45f882' : pal.primary, pointerEvents: 'none', '--mh-fill': `${Math.max(0, Math.min(100, ((p.value - p.min) / Math.max(1e-6, p.max - p.min)) * 100))}%` } as React.CSSProperties} />
      </div>
      <EffectMeter />
    </div><output className="text-xs font-mono-tabular text-[var(--accent-secondary)]">{signedDbLabel(p.display)}</output>
  </div>;
};
interface KnobProps { label: string; value: number; min?: number; max: number; step?: number; ticks?: number; defaultValue: number; display: string; onChange: (value: number) => void; small?: boolean; disabled?: boolean; }
export const Knob: React.FC<KnobProps> = (p) => {
  const { lang } = useI18n();
  const pal = useThemePalette();
  const drag = useRef<{ x: number; y: number; acc: number } | null>(null);
  const activity=useControlActivity();
  const min = p.min ?? 0;
  const range = Math.max(1, p.max - min);
  const set = (v: number) => { if (!p.disabled) { activity.pulse(); p.onChange(Math.round(Math.max(min, Math.min(p.max, v)))); } };
  const fraction = (p.value - min) / range;
  const angle = -135 + fraction * 270;
  const tickCount = p.ticks ?? (Math.min(20, range) + 1);
  const bipolar = min < 0 && p.max > 0;
  const keyStep = p.step ?? 1;
  const pixelsPerUnit = Math.max(0.65, 110 / range);
  return <div className={`zonyx-knob flex flex-col items-center gap-2 min-w-0${activity.active ? ' is-adjusting' : ''}`} style={{ opacity: p.disabled ? 0.4 : 1 }}
    onDoubleClick={() => set(p.defaultValue)}>
    <span className="text-xs font-semibold">{p.label}</span>
    <div role="slider" tabIndex={p.disabled ? -1 : 0} aria-disabled={p.disabled} aria-label={p.label} aria-valuemin={min} aria-valuemax={p.max} aria-valuenow={p.value} aria-valuetext={p.display}
      style={{ touchAction: 'none', cursor: p.disabled ? 'default' : 'ns-resize' }}
      onPointerDown={(e) => { if (p.disabled || e.button !== 0) return; e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, acc: p.value }; activity.begin(); }}
      onPointerMove={(e) => { const d = drag.current; if (d) { const delta = (d.y - e.clientY) + (e.clientX - d.x); d.x = e.clientX; d.y = e.clientY; d.acc = Math.max(min, Math.min(p.max, d.acc + delta / (pixelsPerUnit * (e.shiftKey ? 10 : 1)))); set(d.acc); } }}
      onPointerUp={() => { drag.current = null; activity.end(); }} onPointerCancel={() => { drag.current = null; activity.end(); }} onLostPointerCapture={() => { drag.current = null; activity.end(); }}
      onKeyDown={(e) => {
        if (['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
          e.preventDefault();
          set(e.key === 'Home' ? min : e.key === 'End' ? p.max : p.value + (e.key === 'ArrowUp' || e.key === 'ArrowRight' ? keyStep : -keyStep));
        }
      }}>
      <svg width={p.small ? 72 : 100} height={p.small ? 72 : 100} viewBox="0 0 100 100" aria-hidden="true">
        <KnobTicks fraction={fraction} count={tickCount} center={50} inner={38} outer={45}/>
        <circle cx="50" cy="50" r="31" fill={pal.id === 'default' ? '#3d2466' : pal.knobRim} stroke={pal.id === 'default' ? '#bd93f9' : pal.knobStroke} strokeWidth="2" />
        <circle cx="50" cy="50" r="27" fill={pal.id === 'default' ? '#922bec' : pal.knobBody} stroke={pal.id === 'default' ? '#c276ff' : pal.knobStroke} />
        <line x1="50" y1="29" x2="50" y2="22" stroke={pal.id === 'default' ? '#45f882' : pal.primary} strokeWidth="3.5" strokeLinecap="round" transform={`rotate(${angle} 50 50)`} />
      </svg>{isPanKnobLabel(p.label)&&<div className="zonyx-pan-labels" style={{width:p.small?72:100}} aria-hidden="true"><PositionLabel fraction={fraction} position={0}>{tx('Gauche','Left',lang)}</PositionLabel><PositionLabel fraction={fraction} position={1}>{tx('Droite','Right',lang)}</PositionLabel></div>}
    </div><output className="text-[11px] text-center text-[var(--accent-secondary)]">{signedDbLabel(p.display)}</output>
  </div>;
};
const modes: DelayMode[] = ['mono', 'stereo', 'ping-pong', 'off'];
export const DelayModeSwitch: React.FC<{ value: DelayMode; onChange: (mode: DelayMode) => void }> = ({ value, onChange }) => {
  const { lang } = useI18n();
  const group = useRef<HTMLDivElement>(null);
  const index = Math.max(0, modes.indexOf(value));
  const select = (next: number) => {
    onChange(modes[next]);
    group.current?.querySelectorAll<HTMLButtonElement>('button[role="radio"]')[next]?.focus();
  };
  return <div ref={group} role="radiogroup" aria-label={tx("Mode du délai", "Delay mode", lang)} aria-orientation="vertical" className="zonyx-delay-mode"
    onDoubleClick={() => select(3)}
    onKeyDown={(e) => {
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? modes.length - 1
        : (index + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + modes.length) % modes.length;
      select(next);
    }}>
    {modes.map((mode, i) => <button type="button" role="radio" key={mode} aria-checked={value === mode}
      tabIndex={value === mode ? 0 : -1} className="zonyx-delay-mode-position" onClick={() => onChange(mode)}>
      <span className="zonyx-delay-mode-contact" aria-hidden="true" /><span>{['Mono', tx("Stéréo", "Stereo", lang), 'Ping-pong', 'Off'][i]}</span>
    </button>)}
  </div>;
};
