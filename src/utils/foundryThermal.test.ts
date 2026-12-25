import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRangePercent, installFoundryThermal } from './foundryThermal';

class FakeEmitter {
  listeners = new Map<string, Set<EventListener>>();
  addEventListener(type: string, cb: EventListener) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(cb);
  }
  removeEventListener(type: string, cb: EventListener) {
    this.listeners.get(type)?.delete(cb);
  }
  emit(type: string, event: Record<string, unknown>) {
    for (const cb of this.listeners.get(type) ?? []) {
      cb(event as unknown as Event);
    }
  }
}

function makeFakeControl(matchesSelector: string) {
  const attrs = new Map<string, string>();
  const styleProps = new Map<string, string>();
  let range: HTMLInputElement | null = null;
  const el = {
    matches: (sel: string) => sel.split(',').some((s) => s.trim() === matchesSelector),
    closest: (sel: string) => (sel.includes(matchesSelector) ? el : null),
    setAttribute: (k: string, v: string) => attrs.set(k, v),
    getAttribute: (k: string) => attrs.get(k) ?? null,
    removeAttribute: (k: string) => attrs.delete(k),
    querySelector: () => range,
    style: {
      setProperty: (k: string, v: string) => styleProps.set(k, v),
      getPropertyValue: (k: string) => styleProps.get(k) ?? '',
    },
    setRange: (r: HTMLInputElement) => {
      range = r;
    },
  };
  return el;
}

test('computeRangePercent calculates clamped 0..100 values safely', () => {
  assert.equal(computeRangePercent({ min: '0', max: '100', value: '37' } as HTMLInputElement), 37);
  assert.equal(computeRangePercent({ min: '-40', max: '12', value: '0' } as HTMLInputElement), (40 / 52) * 100);
  assert.equal(computeRangePercent({ min: '0', max: '100', value: '150' } as HTMLInputElement), 100);
  assert.equal(computeRangePercent({ min: '0', max: '100', value: '-20' } as HTMLInputElement), 0);
  assert.equal(computeRangePercent({ min: '10', max: '10', value: '10' } as HTMLInputElement), 0);
});

test('installFoundryThermal is a complete no-op outside foundry theme', () => {
  const prevDoc = (globalThis as { document?: Document }).document;
  const prevWin = (globalThis as { window?: Window }).window;

  const root = new FakeEmitter();
  const win = new FakeEmitter();
  let theme = 'default';
  const fakeDoc = {
    documentElement: {
      getAttribute: (k: string) => (k === 'data-theme' ? (theme === 'default' ? null : theme) : null),
    },
  };

  Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true });
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true });

  const dispose = installFoundryThermal(root as unknown as HTMLElement, { coolDelayMs: 20, coolDurationMs: 40 });
  const knob = makeFakeControl('.zonyx-parameter');

  try {
    root.emit('pointerdown', { button: 0, target: knob });
    assert.equal(knob.getAttribute('data-foundry-hot'), null);

    theme = 'matrix';
    root.emit('pointerdown', { button: 0, target: knob });
    assert.equal(knob.getAttribute('data-foundry-hot'), null);
  } finally {
    dispose();
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true });
    Object.defineProperty(globalThis, 'window', { value: prevWin, configurable: true });
  }
});

test('installFoundryThermal transitions active -> cooling -> cleared and tracks fader thumb', async () => {
  const prevDoc = (globalThis as { document?: Document }).document;
  const prevWin = (globalThis as { window?: Window }).window;

  const root = new FakeEmitter();
  const win = new FakeEmitter();
  const fakeDoc = {
    documentElement: {
      getAttribute: (k: string) => (k === 'data-theme' ? 'foundry' : null),
    },
  };

  Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true });
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true });

  const dispose = installFoundryThermal(root as unknown as HTMLElement, { coolDelayMs: 15, coolDurationMs: 35 });
  const fader = makeFakeControl('.zonyx-rv-fader-track');
  const rangeInput = {
    min: '0',
    max: '100',
    value: '65',
    matches: (sel: string) => sel === 'input[type="range"]',
    closest: (sel: string) => (sel.includes('.zonyx-rv-fader-track') ? fader : null),
  } as unknown as HTMLInputElement;
  fader.setRange(rangeInput);

  try {
    root.emit('pointerdown', { button: 0, target: rangeInput });
    assert.equal(fader.getAttribute('data-foundry-hot'), 'active');
    assert.equal(fader.style.getPropertyValue('--fd-thumb-pos'), '65.0%');

    rangeInput.value = '82';
    win.emit('pointermove', { target: rangeInput });
    assert.equal(fader.style.getPropertyValue('--fd-thumb-pos'), '82.0%');

    win.emit('pointerup', {});
    assert.equal(fader.getAttribute('data-foundry-hot'), 'cooling');

    await new Promise((r) => setTimeout(r, 60));
    assert.equal(fader.getAttribute('data-foundry-hot'), null);

    // Wheel pulse triggers active -> cooling -> cleared automatically
    root.emit('wheel', { target: fader });
    assert.equal(fader.getAttribute('data-foundry-hot'), 'active');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(fader.getAttribute('data-foundry-hot'), 'cooling');
    await new Promise((r) => setTimeout(r, 55));
    assert.equal(fader.getAttribute('data-foundry-hot'), null);
  } finally {
    dispose();
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true });
    Object.defineProperty(globalThis, 'window', { value: prevWin, configurable: true });
  }
});
