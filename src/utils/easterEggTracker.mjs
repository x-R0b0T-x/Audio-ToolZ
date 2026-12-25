/**
 * Persistent registry & discovery tracker for Audio ToolZ's hidden Easter Eggs.
 * Tracks the 6 base Easter Eggs (displaying X/6) PLUS the hidden final secret
 * ('self-destruct') unlocked by clicking the 6/6 badge, which transforms the
 * counter into 7/7 once the pixel self-destruct scare finishes.
 */

export const EASTER_EGG_STORAGE_KEY = 'audio-toolz:easter-eggs-v1';
export const EASTER_EGG_EVENT = 'audio-toolz:easter-egg-discovered';

export const BASE_EASTER_EGG_CATALOG = [
  {
    id: 'logo-party',
    fr: 'Fête secrète du logo',
    en: 'Secret logo party',
  },
  {
    id: 'angry-soundcard',
    fr: 'Easter Egg Pasta (Cartes son)',
    en: 'Creepypasta Egg (Sound cards)',
  },
  {
    id: 'oscillo-peek',
    fr: 'ZØNYX blasé (Oscilloscope)',
    en: 'Unimpressed ZØNYX (Scope)',
  },
  {
    id: 'clock-jokes',
    fr: 'Horloge bavarde',
    en: 'Chatty studio clock',
  },
  {
    id: 'idle-sonic',
    fr: 'ZØNYX impatient',
    en: 'Impatient ZØNYX',
  },
  {
    id: 'loud-ears',
    fr: 'Mes oreilles ! (Volume max)',
    en: 'My ears! (Max volume)',
  },
  {
    id: 'konami-toasty',
    fr: 'Coucou ! (Code secret)',
    en: 'Hello! (Secret code)',
  },
];

export const SECRET_SIXTH_EGG = {
  id: 'self-destruct',
  fr: 'Auto-destruction (Secret final !)',
  en: 'Self-destruct (Final secret!)',
};

export const EASTER_EGG_CATALOG = [...BASE_EASTER_EGG_CATALOG, SECRET_SIXTH_EGG];

const BASE_IDS = new Set(BASE_EASTER_EGG_CATALOG.map((item) => item.id));
const VALID_IDS = new Set(EASTER_EGG_CATALOG.map((item) => item.id));

export function readDiscoveredEasterEggs(storage) {
  const store =
    storage ??
    (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  if (!store) return [];
  try {
    const raw = store.getItem(EASTER_EGG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const unique = [];
    for (const id of parsed) {
      if (typeof id === 'string' && VALID_IDS.has(id) && !unique.includes(id)) {
        unique.push(id);
      }
    }
    return unique;
  } catch {
    return [];
  }
}

export function discoverEasterEgg(id, storage) {
  if (!VALID_IDS.has(id)) {
    return { discovered: readDiscoveredEasterEggs(storage), isNew: false };
  }
  const current = readDiscoveredEasterEggs(storage);
  if (current.includes(id)) {
    return { discovered: current, isNew: false };
  }
  const next = [...current, id];
  const store =
    storage ??
    (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  if (store) {
    try {
      store.setItem(EASTER_EGG_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota / private mode failures
    }
  }
  if (!storage && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(EASTER_EGG_EVENT, { detail: { id, discovered: next } })
    );
  }
  return { discovered: next, isNew: true };
}

export function resetEasterEggs(storage) {
  const store =
    storage ??
    (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  if (store) {
    try {
      if (typeof store.removeItem === 'function') {
        store.removeItem(EASTER_EGG_STORAGE_KEY);
      } else {
        store.setItem(EASTER_EGG_STORAGE_KEY, '[]');
      }
    } catch {
      // Ignore storage quota / private mode failures
    }
  }
  if (!storage && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(EASTER_EGG_EVENT, { detail: { id: null, discovered: [], reset: true } })
    );
  }
  return [];
}

/**
 * Computes counter display state:
 * - Shows X/6 until 'self-destruct' is discovered.
 * - Clicking the badge when all 6 base eggs are found (and final secret not yet unlocked)
 *   arms the hidden pixel self-destruct scare.
 * - Once 'self-destruct' is unlocked, displays baseCount+1 / 7 and reveals the final secret entry.
 */
export function getEasterEggProgress(discovered) {
  const baseCount = discovered.filter((id) => BASE_IDS.has(id)).length;
  const hasSixth = discovered.includes(SECRET_SIXTH_EGG.id);
  const readyForFinalScare = baseCount >= BASE_EASTER_EGG_CATALOG.length && !hasSixth;
  const shownCount = hasSixth ? baseCount + 1 : baseCount;
  const shownTotal = hasSixth
    ? EASTER_EGG_CATALOG.length
    : BASE_EASTER_EGG_CATALOG.length;
  return {
    baseCount,
    hasSixth,
    readyForFinalScare,
    shownCount,
    shownTotal,
    visibleCatalog: hasSixth ? EASTER_EGG_CATALOG : BASE_EASTER_EGG_CATALOG,
  };
}
