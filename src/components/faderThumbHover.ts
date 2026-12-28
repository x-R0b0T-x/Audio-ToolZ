import './faderRings.css';

const HOVER = 'data-thumb-hover';
const GRAB = 'data-thumb-grab';
const ACTIVE = 'data-thumb-active';
const FADER_BAND_SELECTOR =
  '.zonyx-pitcher-fader, .zonyx-rv-fader-track, .zonyx-rv-faders > label, [data-zonyx-fader-band]';

let hovered: HTMLInputElement | null = null;
let grabbed: HTMLInputElement | null = null;
const activeTimers = new WeakMap<HTMLInputElement, number>();

function isSupportedFader(input: HTMLInputElement): boolean {
  if (input.type !== 'range') return false;
  if (input.closest('.zonyx-gain')) return false;
  return (
    input.classList.contains('studio-slider') ||
    input.classList.contains('studio-fader-vertical') ||
    input.classList.contains('zonyx-pitcher-horizontal') ||
    !!input.closest('.zonyx-advanced, aside, [role="dialog"]')
  );
}

function resolveFader(target: EventTarget | null): HTMLInputElement | null {
  if (target instanceof HTMLInputElement && isSupportedFader(target)) return target;
  if (!(target instanceof Element)) return null;
  const band = target.closest(FADER_BAND_SELECTOR);
  if (band) {
    const input = band.querySelector<HTMLInputElement>('input[type="range"]');
    if (input && isSupportedFader(input)) return input;
  }
  const host = target.closest('.zonyx-fader-track, div, label');
  if (!host) return null;
  const input = host.querySelector<HTMLInputElement>(':scope > input[type="range"]');
  return input && isSupportedFader(input) ? input : null;
}

function syncFaderPct(input: HTMLInputElement): void {
  if (input.type !== 'range') return;
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const val = Number(input.value);
  const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
  const css = `${pct.toFixed(2)}%`;
  input.style.setProperty('--fader-pct', css);
  const host = input.closest<HTMLElement>('.zonyx-rv-fader-track, .zonyx-fader-track, .zm-metal-fader');
  if (host) {
    host.style.setProperty('--fader-pct', css);
  }
}

function syncAllFaders(): void {
  document.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach(syncFaderPct);
}

function setHovered(next: HTMLInputElement | null): void {
  if (next === hovered) return;
  hovered?.removeAttribute(HOVER);
  next?.setAttribute(HOVER, 'true');
  if (next) syncFaderPct(next);
  hovered = next;
}

function pulseActive(input: HTMLInputElement): void {
  if (input.disabled) return;
  syncFaderPct(input);
  input.setAttribute(ACTIVE, 'true');
  const prev = activeTimers.get(input);
  if (prev) window.clearTimeout(prev);
  activeTimers.set(
    input,
    window.setTimeout(() => {
      input.removeAttribute(ACTIVE);
      activeTimers.delete(input);
    }, 650)
  );
}

function onThumb(input: HTMLInputElement, e: PointerEvent): boolean {
  const r = input.getBoundingClientRect();
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const f = max > min ? Math.max(0, Math.min(1, (Number(input.value) - min) / (max - min))) : 0;
  if (r.height > r.width) {
    const half = input.closest('.zonyx-rv-faders') ? 9 : 12;
    const y = r.top + half + (r.height - half * 2) * (1 - f);
    return Math.abs(e.clientY - y) <= half + 5 && Math.abs(e.clientX - (r.left + r.width / 2)) <= half + 6;
  }
  const half = input.classList.contains('zonyx-pitcher-horizontal')
    ? 13
    : input.classList.contains('studio-slider')
      ? 8
      : 12;
  const x = r.left + half + (r.width - half * 2) * f;
  return Math.abs(e.clientX - x) <= half + 4 && Math.abs(e.clientY - (r.top + r.height / 2)) <= half + 5;
}

if (typeof document !== 'undefined') {
  const win = window as unknown as { __zonyxFaderHoverCleanup?: () => void };
  win.__zonyxFaderHoverCleanup?.();

  const onPointerMove = (e: PointerEvent) => {
    const t = resolveFader(e.target);
    if (t) syncFaderPct(t);
    const next = t && !t.disabled && (onThumb(t, e) || grabbed === t) ? t : null;
    setHovered(next);
    if (grabbed && !grabbed.disabled) {
      pulseActive(grabbed);
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const t = resolveFader(e.target);
    if (t) syncFaderPct(t);
    if (t && !t.disabled && (e.target === t || getComputedStyle(t).pointerEvents === 'none')) {
      grabbed = t;
      grabbed.setAttribute(GRAB, 'true');
      pulseActive(grabbed);
    }
  };

  const pulseFromEvent = (e: Event) => {
    const raw = e.target;
    if (raw instanceof HTMLInputElement && raw.type === 'range') syncFaderPct(raw);
    const t = resolveFader(raw);
    if (t) pulseActive(t);
  };

  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || !(e.deltaY || e.deltaX)) return;
    const t = resolveFader(e.target);
    if (t) pulseActive(t);
  };

  const onPointerUp = (e: PointerEvent) => {
    const prev = grabbed;
    grabbed?.removeAttribute(GRAB);
    grabbed = null;
    if (prev) {
      syncFaderPct(prev);
      const t = resolveFader(e.target);
      setHovered(t && !t.disabled && onThumb(t, e) ? t : null);
    }
  };

  const clearAll = () => {
    grabbed?.removeAttribute(GRAB);
    grabbed = null;
    setHovered(null);
  };

  const onPointerLeave = () => {
    if (!grabbed) setHovered(null);
  };

  syncAllFaders();
  let rafSync = 0;
  const observer = new MutationObserver(() => {
    if (rafSync) return;
    rafSync = window.requestAnimationFrame(() => {
      rafSync = 0;
      syncAllFaders();
    });
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  document.addEventListener('pointermove', onPointerMove, true);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('input', pulseFromEvent, true);
  document.addEventListener('change', pulseFromEvent, true);
  document.addEventListener('wheel', onWheel, { capture: true, passive: true });
  document.addEventListener('keydown', pulseFromEvent, true);
  document.addEventListener('pointerup', onPointerUp, true);
  document.addEventListener('pointercancel', clearAll, true);
  document.addEventListener('pointerleave', onPointerLeave);
  window.addEventListener('blur', clearAll);

  win.__zonyxFaderHoverCleanup = () => {
    clearAll();
    observer.disconnect();
    if (rafSync) window.cancelAnimationFrame(rafSync);
    document.removeEventListener('pointermove', onPointerMove, true);
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('input', pulseFromEvent, true);
    document.removeEventListener('change', pulseFromEvent, true);
    document.removeEventListener('wheel', onWheel, true);
    document.removeEventListener('keydown', pulseFromEvent, true);
    document.removeEventListener('pointerup', onPointerUp, true);
    document.removeEventListener('pointercancel', clearAll, true);
    document.removeEventListener('pointerleave', onPointerLeave);
    window.removeEventListener('blur', clearAll);
  };
}

export {};
