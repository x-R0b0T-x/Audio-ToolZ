/**
 * Controleur thermique d'interaction pour le theme Foundry.
 *
 * Cycle thermique :
 * - Strictement inactif hors `data-theme="foundry"` (aucun attribut ni timer pose).
 * - A l'interaction (`pointerdown`, `wheel`, `input`, `keydown` directionnel) :
 *   pose `data-foundry-hot="active"` sur le conteneur du potard ou du fader.
 * - Au relachement ou apres un bref delai d'inactivite (220 ms) :
 *   passe `data-foundry-hot="cooling"` (braise residuelle qui retombe),
 *   puis retire l'attribut apres 950 ms.
 * - Met a jour `--fd-thumb-pos` (0%..100%) sur le conteneur du fader pour que
 *   le foyer incandescent suive la poignee en temps reel.
 */

const CONTROL_SELECTOR = [
  '.zonyx-parameter',
  '.zonyx-knob',
  '.zm-studio-knob',
  '[data-zonyx-fader-band]',
  '.zonyx-rv-fader-track',
  '.zonyx-fader-track',
  '.zm-fader',
  '.zonyx-pitcher-fader',
].join(', ');

const COOL_DELAY_MS = 220;
const COOL_DURATION_MS = 950;

const NAV_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

function isFoundryActive(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.getAttribute('data-theme') === 'foundry';
}

function isDisabledElement(el: Element): boolean {
  if (el.matches('.is-disabled, :disabled, [aria-disabled="true"]')) return true;
  if (el.closest('fieldset:disabled, [inert], [aria-disabled="true"]')) return true;
  return false;
}

export function findThermalControl(target: EventTarget | null): HTMLElement | null {
  if (!target || typeof (target as Element).closest !== 'function') return null;
  const el = target as Element;

  // Ignore text/numeric entry inputs inside knob readouts
  if (el.matches('input[type="text"], input[type="number"], textarea, select')) {
    return null;
  }

  const matched = el.closest(CONTROL_SELECTOR);
  if (matched && typeof (matched as HTMLElement).setAttribute === 'function') {
    if (isDisabledElement(matched)) return null;
    if (el.matches('input[type="range"]') && isDisabledElement(el)) return null;
    return matched as HTMLElement;
  }

  if (el.matches('input[type="range"].studio-fader-vertical, input[type="range"].studio-slider')) {
    if (isDisabledElement(el)) return null;
    const parent = el.parentElement;
    if (parent && !isDisabledElement(parent)) return parent;
  }

  return null;
}

export function computeRangePercent(input: HTMLInputElement): number {
  const min = input.min === '' ? 0 : Number(input.min);
  const max = input.max === '' ? 100 : Number(input.max);
  const val = Number(input.value);
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(val) || max <= min) {
    return 0;
  }
  return Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
}

function syncThumbPosition(control: HTMLElement, target: EventTarget | null): void {
  let range: HTMLInputElement | null = null;
  if (target && typeof (target as Element).matches === 'function') {
    if ((target as Element).matches('input[type="range"]')) {
      range = target as HTMLInputElement;
    }
  }
  if (!range && typeof control.querySelector === 'function') {
    range = control.querySelector('input[type="range"]');
  }
  if (!range) return;
  const pct = computeRangePercent(range);
  control.style.setProperty('--fd-thumb-pos', `${pct.toFixed(1)}%`);
}

export interface FoundryThermalTimers {
  coolDelayMs?: number;
  coolDurationMs?: number;
}

export function installFoundryThermal(
  root: HTMLElement,
  timers: FoundryThermalTimers = {}
): () => void {
  const coolDelayMs = timers.coolDelayMs ?? COOL_DELAY_MS;
  const coolDurationMs = timers.coolDurationMs ?? COOL_DURATION_MS;

  const idleTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  const coolTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  let heldControl: HTMLElement | null = null;

  const clearTimersFor = (el: HTMLElement) => {
    const it = idleTimers.get(el);
    if (it !== undefined) {
      clearTimeout(it);
      idleTimers.delete(el);
    }
    const ct = coolTimers.get(el);
    if (ct !== undefined) {
      clearTimeout(ct);
      coolTimers.delete(el);
    }
  };

  const clearAll = () => {
    for (const el of new Set([...idleTimers.keys(), ...coolTimers.keys()])) {
      clearTimersFor(el);
      el.removeAttribute('data-foundry-hot');
    }
    if (heldControl) {
      heldControl.removeAttribute('data-foundry-hot');
      heldControl = null;
    }
  };

  const cool = (el: HTMLElement) => {
    clearTimersFor(el);
    el.setAttribute('data-foundry-hot', 'cooling');
    const ct = setTimeout(() => {
      coolTimers.delete(el);
      if (heldControl !== el) {
        el.removeAttribute('data-foundry-hot');
      }
    }, coolDurationMs);
    coolTimers.set(el, ct);
  };

  const ignite = (el: HTMLElement, held: boolean, target: EventTarget | null) => {
    clearTimersFor(el);
    el.setAttribute('data-foundry-hot', 'active');
    syncThumbPosition(el, target);
    if (held) {
      if (heldControl && heldControl !== el) {
        cool(heldControl);
      }
      heldControl = el;
    } else if (heldControl !== el) {
      const it = setTimeout(() => {
        idleTimers.delete(el);
        if (heldControl !== el) cool(el);
      }, coolDelayMs);
      idleTimers.set(el, it);
    }
  };

  const onPointerDown = (e: Event) => {
    if (!isFoundryActive()) return;
    const pe = e as PointerEvent;
    if (typeof pe.button === 'number' && pe.button !== 0) return;
    const control = findThermalControl(e.target);
    if (!control) return;
    // Prevent accidental blue text selection on background labels during knob/fader drag
    if (
      typeof window !== 'undefined' &&
      typeof window.getSelection === 'function' &&
      !(e.target as Element).matches?.('input, textarea, select')
    ) {
      window.getSelection()?.removeAllRanges();
    }
    ignite(control, true, e.target);
  };

  const onPointerMove = (e: Event) => {
    if (!isFoundryActive() || !heldControl) return;
    syncThumbPosition(heldControl, e.target);
  };

  const onPointerRelease = () => {
    if (!heldControl) return;
    const releasing = heldControl;
    heldControl = null;
    if (!isFoundryActive()) {
      releasing.removeAttribute('data-foundry-hot');
      return;
    }
    cool(releasing);
  };

  const onWheel = (e: Event) => {
    if (!isFoundryActive()) return;
    const control = findThermalControl(e.target);
    if (!control) return;
    ignite(control, false, e.target);
  };

  const onInput = (e: Event) => {
    if (!isFoundryActive()) return;
    const control = findThermalControl(e.target);
    if (!control) return;
    ignite(control, heldControl === control, e.target);
  };

  const onKeyDown = (e: Event) => {
    if (!isFoundryActive()) return;
    const ke = e as KeyboardEvent;
    if (!NAV_KEYS.has(ke.key)) return;
    const control = findThermalControl(e.target);
    if (!control) return;
    ignite(control, false, e.target);
  };

  const onBlur = (e: Event) => {
    if (!isFoundryActive()) return;
    const control = findThermalControl(e.target);
    if (!control) return;
    if (heldControl === control) heldControl = null;
    if (control.getAttribute('data-foundry-hot') === 'active') {
      cool(control);
    }
  };

  root.addEventListener('pointerdown', onPointerDown, true);
  root.addEventListener('wheel', onWheel, { passive: true, capture: true });
  root.addEventListener('input', onInput, true);
  root.addEventListener('keydown', onKeyDown, true);
  root.addEventListener('focusout', onBlur, true);
  window.addEventListener('pointermove', onPointerMove, true);
  window.addEventListener('pointerup', onPointerRelease, true);
  window.addEventListener('pointercancel', onPointerRelease, true);

  return () => {
    root.removeEventListener('pointerdown', onPointerDown, true);
    root.removeEventListener('wheel', onWheel, true);
    root.removeEventListener('input', onInput, true);
    root.removeEventListener('keydown', onKeyDown, true);
    root.removeEventListener('focusout', onBlur, true);
    window.removeEventListener('pointermove', onPointerMove, true);
    window.removeEventListener('pointerup', onPointerRelease, true);
    window.removeEventListener('pointercancel', onPointerRelease, true);
    clearAll();
  };
}
