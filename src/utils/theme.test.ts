import test from 'node:test';
import assert from 'node:assert/strict';
import { THEMES, isValidTheme, getTheme, setTheme, initTheme } from './theme';

test('theme registry includes default, matrix, foundry, candy, metallic, and dream', () => {
  assert.deepEqual(THEMES, ['default', 'matrix', 'foundry', 'candy', 'metallic', 'dream']);
  assert.equal(isValidTheme('default'), true);
  assert.equal(isValidTheme('matrix'), true);
  assert.equal(isValidTheme('foundry'), true);
  assert.equal(isValidTheme('candy'), true);
  assert.equal(isValidTheme('metallic'), true);
  assert.equal(isValidTheme('dream'), true);
  assert.equal(isValidTheme('unknown'), false);
  assert.equal(isValidTheme(null), false);
});

test('setTheme updates data-theme and localStorage safely', () => {
  const prevDoc = (globalThis as { document?: Document }).document;
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;

  const attrs = new Map<string, string>();
  const store = new Map<string, string>();
  const fakeDoc = {
    documentElement: {
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
      getAttribute: (k: string) => attrs.get(k) ?? null,
    },
  };
  const fakeStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: fakeStorage, configurable: true });

  try {
    initTheme();
    setTheme('dream');
    assert.equal(getTheme(), 'dream');
    assert.equal(attrs.get('data-theme'), 'dream');
    assert.equal(store.get('audiotoolz.theme'), 'dream');

    setTheme('metallic');
    assert.equal(getTheme(), 'metallic');
    assert.equal(attrs.get('data-theme'), 'metallic');
    assert.equal(store.get('audiotoolz.theme'), 'metallic');

    setTheme('candy');
    assert.equal(getTheme(), 'candy');
    assert.equal(attrs.get('data-theme'), 'candy');
    assert.equal(store.get('audiotoolz.theme'), 'candy');

    setTheme('foundry');
    assert.equal(getTheme(), 'foundry');
    assert.equal(attrs.get('data-theme'), 'foundry');
    assert.equal(store.get('audiotoolz.theme'), 'foundry');

    setTheme('matrix');
    assert.equal(getTheme(), 'matrix');
    assert.equal(attrs.get('data-theme'), 'matrix');
    assert.equal(store.get('audiotoolz.theme'), 'matrix');

    setTheme('default');
    assert.equal(getTheme(), 'default');
    assert.equal(attrs.has('data-theme'), false);
    assert.equal(store.get('audiotoolz.theme'), 'default');
  } finally {
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true });
    Object.defineProperty(globalThis, 'localStorage', { value: prevStorage, configurable: true });
  }
});

test('initTheme is safe in SSR environments without document', () => {
  const prevDoc = (globalThis as { document?: Document }).document;
  Object.defineProperty(globalThis, 'document', { value: undefined, configurable: true });
  try {
    assert.doesNotThrow(() => initTheme());
    assert.doesNotThrow(() => setTheme('foundry'));
    setTheme('default');
  } finally {
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true });
  }
});
