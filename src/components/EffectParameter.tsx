import {signedDb} from '../utils/presentationFormat';
import React, { useEffect, useRef, useState } from 'react';
import {useControlActivity as useActivity} from '../utils/useControlActivity';
import './knobStates.css';
import {KnobTicks} from './KnobTicks';
import { parameterValue, stepParameter, type ParameterSpec } from './effectUiMath';
import {NumericValue} from './NumericValue';
import {useFineSlider} from './useFineSlider';
type Props = {
  label: string;
  value: number;
  initial: number;
  spec: ParameterSpec;
  unit?: string;
  onChange: (v: number) => void;
  compact?: boolean;
  displayValue?: number;
  onDisplayCommit?: (v: number) => void;
  disabled?: boolean;
  disabledNote?: string;
};

export interface EffectParameterHandlerDeps {
  value: number;
  initial: number;
  spec: ParameterSpec;
  disabled: boolean;
  onChange: (v: number) => void;
  onDisplayCommit?: (v: number) => void;
  beginActivity: () => void;
  endActivity: () => void;
  pulseActivity: () => void;
  dragRef: { current: { x: number; y: number; fraction: number } | null };
}

export function parameterFraction(value: number, spec: ParameterSpec): number {
  return spec.logarithmic
    ? Math.log(value / spec.min) / Math.log(spec.max / spec.min)
    : (value - spec.min) / (spec.max - spec.min);
}

/**
 * Source unique des gestionnaires d'interactions de EffectParameter.
 * Lorsque `disabled === true`, bloque souris/glisser-déposer, tactile, molette,
 * double-clic, clavier et saisie numérique sans jamais appeler `onChange`.
 */
export function createEffectParameterHandlers(deps: EffectParameterHandlerDeps) {
  const s = deps.spec;
  const setFraction = (v: number) => {
    if (deps.disabled) return;
    const clamped = Math.max(0, Math.min(1, v));
    deps.onChange(
      parameterValue(
        s.logarithmic
          ? s.min * (s.max / s.min) ** clamped
          : s.min + (s.max - s.min) * v,
        s
      )
    );
  };
  const end = () => {
    deps.dragRef.current = null;
    if (!deps.disabled) deps.endActivity();
  };
  return {
    onDoubleClick: () => {
      if (deps.disabled) return;
      deps.onChange(deps.initial);
    },
    onPointerDown: (e: {
      button: number;
      clientX: number;
      clientY: number;
      pointerId: number;
      preventDefault: () => void;
      currentTarget: { focus?: () => void; setPointerCapture?: (id: number) => void };
    }) => {
      if (deps.disabled || e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.focus?.();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      deps.dragRef.current = {
        x: e.clientX,
        y: e.clientY,
        fraction: Math.max(0, Math.min(1, parameterFraction(deps.value, s))),
      };
      deps.beginActivity();
    },
    onPointerMove: (e: { clientX: number; clientY: number; shiftKey?: boolean }) => {
      if (deps.disabled) {
        deps.dragRef.current = null;
        return;
      }
      const d = deps.dragRef.current;
      if (!d) return;
      const delta = d.y - e.clientY + (e.clientX - d.x);
      d.x = e.clientX;
      d.y = e.clientY;
      d.fraction = Math.max(0, Math.min(1, d.fraction + delta / (e.shiftKey ? 1600 : 160)));
      setFraction(d.fraction);
    },
    onTouchStart: (e?: { preventDefault?: () => void; stopPropagation?: () => void }) => {
      if (!deps.disabled) return;
      e?.preventDefault?.();
      e?.stopPropagation?.();
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
    onKeyDown: (e: { key: string; shiftKey?: boolean; preventDefault: () => void }) => {
      if (deps.disabled) return;
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
        return;
      }
      e.preventDefault();
      deps.pulseActivity();
      deps.onChange(
        e.key === 'Home'
          ? deps.initial
          : e.key === 'End'
            ? s.max
            : stepParameter(
                deps.value,
                ['ArrowUp', 'ArrowRight'].includes(e.key) ? 1 : -1,
                Boolean(e.shiftKey),
                s
              )
      );
    },
    onWheel: (direction: number, fine: boolean) => {
      if (deps.disabled) return;
      deps.pulseActivity();
      deps.onChange(stepParameter(deps.value, direction, fine, s));
    },
    onCommit: (v: number) => {
      if (deps.disabled) return;
      deps.pulseActivity();
      if (deps.onDisplayCommit) deps.onDisplayCommit(v);
      else deps.onChange(parameterValue(v, s));
    },
  };
}

function useWheel(
  ref: React.RefObject<HTMLDivElement | null>,
  action: (direction: number, fine: boolean) => void,
  disabled = false
) {
  const callback = useRef(action);
  callback.current = action;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const wheel = (e: WheelEvent) => {
      if (disabledRef.current) return;
      if (e.target instanceof Element && e.target.closest('.zonyx-value-entry input')) return;
      const delta = e.deltaY || e.deltaX;
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        !delta ||
        node.closest('fieldset:disabled,[inert],[aria-disabled="true"]')
      ) {
        return;
      }
      e.preventDefault();
      callback.current(delta < 0 ? 1 : -1, e.shiftKey);
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }, [ref]);
}

export function EffectParameter(p: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; fraction: number } | null>(null);
  const s = p.spec;
  const disabled = Boolean(p.disabled);
  const activity = useActivity();
  const fraction = (v: number) => parameterFraction(v, s);
  const handlers = createEffectParameterHandlers({
    value: p.value,
    initial: p.initial,
    spec: s,
    disabled,
    onChange: p.onChange,
    onDisplayCommit: p.onDisplayCommit,
    beginActivity: activity.begin,
    endActivity: activity.end,
    pulseActivity: activity.pulse,
    dragRef: drag,
  });
  useWheel(ref, handlers.onWheel, disabled);
  return (
    <div
      ref={ref}
      className={`zonyx-parameter${p.compact ? ' compact' : ''}${activity.active && !disabled ? ' is-adjusting' : ''}${disabled ? ' is-disabled' : ''}`}
      aria-disabled={disabled ? 'true' : undefined}
      title={disabled ? p.disabledNote : undefined}
    >
      <span>{p.label}</span>
      <button
        type="button"
        disabled={disabled}
        aria-disabled={disabled ? 'true' : undefined}
        tabIndex={disabled ? -1 : undefined}
        onDoubleClick={handlers.onDoubleClick}
        role="slider"
        aria-label={p.label}
        aria-valuemin={s.min}
        aria-valuemax={s.max}
        aria-valuenow={p.value}
        aria-valuetext={disabled && p.disabledNote ? p.disabledNote : `${p.displayValue ?? p.value} ${p.unit ?? ''}`}
        onPointerDown={handlers.onPointerDown}
        onPointerMove={handlers.onPointerMove}
        onTouchStart={handlers.onTouchStart}
        onPointerUp={handlers.onPointerUp}
        onPointerCancel={handlers.onPointerCancel}
        onLostPointerCapture={handlers.onLostPointerCapture}
        onKeyDown={handlers.onKeyDown}
      >
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <KnobTicks fraction={fraction(p.value)} count={11} center={32} inner={26} outer={30} />
          <circle cx="32" cy="32" r="21" fill="#533271" stroke="currentColor" strokeWidth="2" />
          <line
            x1="32"
            y1="19"
            x2="32"
            y2="11"
            stroke="#fff"
            strokeWidth="3"
            transform={`rotate(${-135 + fraction(p.value) * 270} 32 32)`}
          />
        </svg>
      </button>
      {disabled ? (
        <span className="zonyx-parameter-disabled-note" role="note">
          {p.disabledNote ?? `${p.displayValue ?? p.value}${p.unit ?? ''}`}
        </span>
      ) : (
        <NumericValue
          label={p.label}
          value={p.displayValue ?? p.value}
          min={s.min}
          max={s.max}
          digits={s.digits}
          signed={p.unit?.startsWith('dB')}
          onCommit={handlers.onCommit}
        />
      )}
    </div>
  );
}
export function EffectGain({ label, value, onChange, disabled=false }: { label: string; value: number; onChange: (v: number) => void; disabled?:boolean }) {
  const ref = useRef<HTMLDivElement>(null), activity = useActivity(), [over, setOver] = useState(false), [grabbed, setGrabbed] = useState(false);
  useWheel(ref, (direction, fine) => { if(disabled)return; activity.pulse(); onChange(stepParameter(value, direction, fine, { min: -18, max: 18, step: .5, fine: .1, digits: 1 })); });
  const slider = useFineSlider({ min: -18, max: 18, value, step: .1, fineStep: .01, disabled, onChange, onStart: () => { setGrabbed(true); activity.begin(); }, onEnd: () => { setGrabbed(false); activity.end(); } });
  const onThumb = (e: React.PointerEvent<HTMLElement>) => { if (disabled) return false; const r = e.currentTarget.getBoundingClientRect(), y = r.top + 10 + (r.height - 20) * (1 - (value + 18) / 36); return e.clientX >= r.right - 28 && e.clientX <= r.right + 4 && Math.abs(e.clientY - y) <= 14; };
  return <div ref={ref} className={`zonyx-gain${activity.active ? ' is-adjusting' : ''}${over && !disabled ? ' is-thumb-hover' : ''}${grabbed ? ' is-grabbed' : ''}${disabled?' is-disabled':''}`} onDoubleClick={() => {if(!disabled)onChange(0);}}>
    <div className="zonyx-fader-track" {...slider} onPointerMove={e => { slider.onPointerMove(e); setOver(onThumb(e)); }} onPointerUp={e => { slider.onPointerUp(); setOver(onThumb(e)); }} onPointerLeave={() => setOver(false)} style={{ touchAction: 'none', '--mh-fill': `${Math.max(0, Math.min(100, ((value + 18) / 36) * 100))}%` } as React.CSSProperties}><div className="zonyx-fader-ticks" aria-hidden="true">{Array.from({ length: 13 }, (_, i) => <i key={i} className={i === 6 ? 'zero' : ''} style={{ top: `${i * 100 / 12}%` }}>{i === 6 ? <span>0</span> : null}</i>)}</div>
    <input type="range" disabled={disabled} aria-label={label} aria-orientation="vertical" min={-18} max={18} step={.01} value={value} data-thumb-hover={over&&!disabled?'true':undefined} data-thumb-grab={grabbed?'true':undefined} data-thumb-active={activity.active?'true':undefined} style={{ '--zonyx-f': (value + 18) / 36, pointerEvents: 'none' } as React.CSSProperties} onKeyDown={activity.pulse} onChange={e => onChange(Number(e.target.value))}/></div><output>{signedDb(value,1)}</output>
  </div>;
}
