const ATTR = 'data-zonyx-scroll';

type CleanupHost = Window & { __zonyxScrollbarGlowCleanup?: () => void };

/* Marque l'element qui defile, est survole sur sa barre ou dont la barre est saisie : le CSS allume alors un halo vert lumineux sur la barre. */
export function installScrollbarGlow(): () => void {
  const host = window as CleanupHost;
  host.__zonyxScrollbarGlowCleanup?.();
  const timers = new Map<Element, number>();
  const held = new Set<Element>();
  const hovered = new Set<Element>();

  const clearNow = (el: Element) => {
    const old = timers.get(el);
    if (old) {
      window.clearTimeout(old);
      timers.delete(el);
    }
    if (!held.has(el) && !hovered.has(el)) el.removeAttribute(ATTR);
  };

  const clearLater = (el: Element) => {
    const old = timers.get(el);
    if (old) window.clearTimeout(old);
    timers.set(
      el,
      window.setTimeout(() => {
        timers.delete(el);
        if (!held.has(el) && !hovered.has(el)) el.removeAttribute(ATTR);
      }, 320)
    );
  };

  const glow = (el: Element) => {
    el.setAttribute(ATTR, '');
    clearLater(el);
  };

  const owner = (target: EventTarget | null): Element | null =>
    target === document || target === document.body
      ? document.documentElement
      : target instanceof Element
        ? target
        : null;

  const isOnScrollbar = (el: Element, e: MouseEvent | PointerEvent): boolean => {
    const r = el.getBoundingClientRect();
    const vertical =
      el.scrollHeight > el.clientHeight + 1 &&
      e.clientX >= r.left + el.clientLeft + el.clientWidth - 4 &&
      e.clientX <= r.right + 6 &&
      e.clientY >= r.top &&
      e.clientY <= r.bottom;
    const horizontal =
      el.scrollWidth > el.clientWidth + 1 &&
      e.clientY >= r.top + el.clientTop + el.clientHeight - 4 &&
      e.clientY <= r.bottom + 6 &&
      e.clientX >= r.left &&
      e.clientX <= r.right;
    return vertical || horizontal;
  };

  const findScrollable = (target: EventTarget | null): Element | null => {
    let cur = owner(target);
    while (cur && cur !== document.documentElement) {
      if (cur.scrollHeight > cur.clientHeight + 1 || cur.scrollWidth > cur.clientWidth + 1) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const onScroll = (event: Event) => {
    const el = owner(event.target);
    if (el) glow(el);
  };

  const holdGlow = (el: Element) => {
    const old = timers.get(el);
    if (old) {
      window.clearTimeout(old);
      timers.delete(el);
    }
    el.setAttribute(ATTR, '');
  };

  const release = (event?: Event) => {
    for (const el of Array.from(held)) {
      held.delete(el);
      if (event instanceof MouseEvent && hovered.has(el) && !isOnScrollbar(el, event)) {
        hovered.delete(el);
      }
      clearNow(el);
    }
  };

  const onMove = (event: MouseEvent | PointerEvent) => {
    // Chromium swallows mouseup/pointerup after a native scrollbar drag: clear held as soon as primary button is up.
    if (held.size > 0 && (event.buttons & 1) === 0) {
      release(event);
    }
    const scrollable = findScrollable(event.target);
    for (const prev of Array.from(hovered)) {
      if (prev !== scrollable) {
        hovered.delete(prev);
        clearNow(prev);
      }
    }
    if (!scrollable) return;
    if (isOnScrollbar(scrollable, event)) {
      hovered.add(scrollable);
      holdGlow(scrollable);
    } else if (hovered.delete(scrollable)) {
      clearNow(scrollable);
    }
  };

  const onDown = (event: MouseEvent) => {
    if (event.button !== 0) return;
    const el = findScrollable(event.target) ?? owner(event.target);
    if (!el) return;
    if (isOnScrollbar(el, event)) {
      held.add(el);
      holdGlow(el);
    }
  };

  const onWheel = (event: WheelEvent) => {
    if (held.size > 0 && (event.buttons & 1) === 0) {
      release(event);
    }
  };

  const clearHover = () => {
    for (const el of Array.from(hovered)) {
      hovered.delete(el);
      clearNow(el);
    }
  };

  const onBlur = () => {
    release();
    clearHover();
  };

  document.addEventListener('scroll', onScroll, true);
  document.addEventListener('pointermove', onMove, { capture: true, passive: true });
  document.addEventListener('mousemove', onMove, { capture: true, passive: true });
  document.addEventListener('pointerover', onMove, { capture: true, passive: true });
  document.addEventListener('mouseover', onMove, { capture: true, passive: true });
  document.addEventListener('wheel', onWheel, { capture: true, passive: true });
  document.addEventListener('mouseleave', clearHover);
  window.addEventListener('mousedown', onDown, true);
  window.addEventListener('mouseup', release, true);
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  window.addEventListener('blur', onBlur);

  const dispose = () => {
    document.removeEventListener('scroll', onScroll, true);
    document.removeEventListener('pointermove', onMove, true);
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('pointerover', onMove, true);
    document.removeEventListener('mouseover', onMove, true);
    document.removeEventListener('wheel', onWheel, true);
    document.removeEventListener('mouseleave', clearHover);
    window.removeEventListener('mousedown', onDown, true);
    window.removeEventListener('mouseup', release, true);
    window.removeEventListener('pointerup', release, true);
    window.removeEventListener('pointercancel', release, true);
    window.removeEventListener('blur', onBlur);
    for (const [el, timer] of timers) {
      window.clearTimeout(timer);
      el.removeAttribute(ATTR);
    }
    timers.clear();
    held.clear();
    hovered.clear();
    if (host.__zonyxScrollbarGlowCleanup === dispose) {
      delete host.__zonyxScrollbarGlowCleanup;
    }
  };
  host.__zonyxScrollbarGlowCleanup = dispose;
  return dispose;
}
