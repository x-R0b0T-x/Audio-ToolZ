import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_EASTER_EGG_CATALOG,
  discoverEasterEgg,
  EASTER_EGG_CATALOG,
  getEasterEggProgress,
  readDiscoveredEasterEggs,
  resetEasterEggs,
  SECRET_SIXTH_EGG,
} from './easterEggTracker.mjs';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('EASTER_EGG_CATALOG registers 7 base eggs plus hidden final self-destruct egg in FR and EN', () => {
  assert.equal(BASE_EASTER_EGG_CATALOG.length, 7);
  assert.equal(EASTER_EGG_CATALOG.length, 8);
  assert.equal(SECRET_SIXTH_EGG.id, 'self-destruct');
  for (const item of EASTER_EGG_CATALOG) {
    assert.ok(item.fr.trim().length > 0);
    assert.ok(item.en.trim().length > 0);
    assert.ok(!item.fr.includes('\u2014'));
    assert.ok(!item.en.includes('\u2014'));
  }
});

test('getEasterEggProgress transitions cleanly from X/7 -> readyForFinalScare (7/7) -> 8/8', () => {
  const storage = makeMemoryStorage();
  assert.deepEqual(readDiscoveredEasterEggs(storage), []);

  for (const item of BASE_EASTER_EGG_CATALOG.slice(0, 6)) {
    discoverEasterEgg(item.id, storage);
  }
  const p6 = getEasterEggProgress(readDiscoveredEasterEggs(storage));
  assert.equal(p6.shownCount, 6);
  assert.equal(p6.shownTotal, 7);
  assert.equal(p6.readyForFinalScare, false);

  discoverEasterEgg(BASE_EASTER_EGG_CATALOG[6].id, storage);
  const p7 = getEasterEggProgress(readDiscoveredEasterEggs(storage));
  assert.equal(p7.shownCount, 7);
  assert.equal(p7.shownTotal, 7);
  assert.equal(p7.readyForFinalScare, true);
  assert.equal(p7.visibleCatalog.length, 7);

  discoverEasterEgg('self-destruct', storage);
  const p8 = getEasterEggProgress(readDiscoveredEasterEggs(storage));
  assert.equal(p8.shownCount, 8);
  assert.equal(p8.shownTotal, 8);
  assert.equal(p8.hasSixth, true);
  assert.equal(p8.readyForFinalScare, false);
  assert.equal(p8.visibleCatalog.length, 8);

  resetEasterEggs(storage);
  assert.deepEqual(readDiscoveredEasterEggs(storage), []);
  const p0 = getEasterEggProgress(readDiscoveredEasterEggs(storage));
  assert.equal(p0.shownCount, 0);
  assert.equal(p0.shownTotal, 7);
  assert.equal(p0.hasSixth, false);
  assert.equal(p0.readyForFinalScare, false);
});
