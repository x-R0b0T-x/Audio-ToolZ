import { useSyncExternalStore } from 'react';
import type { Lang } from '../i18n';
import morningStretchImg from '../vault/t3g9p2m5?url';
import morningCoffeeImg from '../vault/w7x1c4r6?url';
import lunchSandwichImg from '../vault/m5q8v3n9?url';
import dinnerPlateImg from '../vault/c2t7h5w4?url';
import lateYawnImg from '../vault/j9f4b1z8?url';
import nightCandleImg from '../vault/n8b5k7f2?url';
import { useVaultUrl } from './vault';
import {
  getMsUntilNextMascotMoodChange,
  resolveMascotMoodId,
  type MascotMoodId,
} from './zonyxSchedule.mjs';

export type { MascotMoodId };

export interface MascotMoodState {
  id: MascotMoodId;
  image: string | null;
  alt: Record<Lang, string>;
  thought: Record<Lang, string>;
}

const MOOD_CATALOG: Record<MascotMoodId, MascotMoodState> = {
  normal: {
    id: 'normal',
    image: null,
    alt: {
      fr: 'ZØNYX vous souhaite la bienvenue',
      en: 'ZØNYX welcomes you to the studio',
    },
    thought: {
      fr: "Et c'est parti !",
      en: "Yeah let's go !",
    },
  },
  'night-candle': {
    id: 'night-candle',
    image: nightCandleImg,
    alt: {
      fr: 'ZØNYX les yeux mi-clos, bonnet de nuit sur la tête, tenant une bougie allumée',
      en: 'ZØNYX with half-closed sleepy eyes, wearing a nightcap and holding a lit candle',
    },
    thought: {
      fr: 'Encore debout à cette heure-là ?\nChut, on mixe en douceur...',
      en: 'Still awake at this hour?\nKeeping the late-night mix cozy...',
    },
  },
  'morning-stretch': {
    id: 'morning-stretch',
    image: morningStretchImg,
    alt: {
      fr: 'ZØNYX s’étire de bon matin avec son bonnet de nuit',
      en: 'ZØNYX stretching happily in the early morning wearing a nightcap',
    },
    thought: {
      fr: 'Bonjour !\nUn bon étirement avant d’attaquer le son...',
      en: 'Good morning!\nA big stretch before hitting the studio...',
    },
  },
  'morning-coffee': {
    id: 'morning-coffee',
    image: morningCoffeeImg,
    alt: {
      fr: 'ZØNYX savoure sa tasse de café fumant du matin',
      en: 'ZØNYX enjoying a steaming hot morning mug of coffee',
    },
    thought: {
      fr: 'Pause café !\nPrêt à sculpter ton son ?',
      en: 'Morning coffee time!\nReady to sculpt some sound?',
    },
  },
  'lunch-sandwich': {
    id: 'lunch-sandwich',
    image: lunchSandwichImg,
    alt: {
      fr: 'ZØNYX tient un grand sandwich entre ses mains pour la pause déjeuner',
      en: 'ZØNYX holding a big lunch sandwich in both hands',
    },
    thought: {
      fr: 'Pause sandwich !\nUn petit creux entre deux pistes ?',
      en: 'Lunch break!\nHungry between two tracks?',
    },
  },
  'dinner-plate': {
    id: 'dinner-plate',
    image: dinnerPlateImg,
    alt: {
      fr: 'ZØNYX tient son couteau et sa fourchette devant son assiette pour le dîner',
      en: 'ZØNYX holding a fork and knife ready for dinner in front of a plate',
    },
    thought: {
      fr: 'À table !\nOn reprend le mix après le dîner ?',
      en: 'Dinner time!\nBack to mixing after a good meal?',
    },
  },
  'late-yawn': {
    id: 'late-yawn',
    image: lateYawnImg,
    alt: {
      fr: 'ZØNYX bâille en s’étirant en fin de soirée',
      en: 'ZØNYX yawning and stretching late in the evening',
    },
    thought: {
      fr: 'Bâille...\nUne dernière piste et au lit !',
      en: 'Yawn...\nOne last track and off to bed!',
    },
  },
};

const listeners = new Set<() => void>();
let currentMoodId: MascotMoodId = resolveMascotMoodId();
let timerId: number | null = null;
let fallbackIntervalId: number | null = null;
let visibilityBound = false;

function refreshMood(): void {
  const next = resolveMascotMoodId();
  if (next !== currentMoodId) {
    currentMoodId = next;
    listeners.forEach((listener) => listener());
  }
  scheduleNextTick();
}

function scheduleNextTick(): void {
  if (typeof window === 'undefined') return;
  if (timerId !== null) {
    window.clearTimeout(timerId);
    timerId = null;
  }
  if (listeners.size === 0) return;
  const delay = Math.min(getMsUntilNextMascotMoodChange(), 15 * 60 * 1000);
  timerId = window.setTimeout(refreshMood, delay);
}

function onVisibilityOrFocus(): void {
  if (typeof document !== 'undefined' && document.hidden) return;
  refreshMood();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== 'undefined') {
    refreshMood();
    fallbackIntervalId = window.setInterval(refreshMood, 30_000);
    if (!visibilityBound) {
      visibilityBound = true;
      document.addEventListener('visibilitychange', onVisibilityOrFocus);
      window.addEventListener('focus', onVisibilityOrFocus);
    }
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      if (fallbackIntervalId !== null) {
        window.clearInterval(fallbackIntervalId);
        fallbackIntervalId = null;
      }
      if (visibilityBound) {
        visibilityBound = false;
        document.removeEventListener('visibilitychange', onVisibilityOrFocus);
        window.removeEventListener('focus', onVisibilityOrFocus);
      }
    }
  };
}

function getSnapshot(): MascotMoodState {
  return MOOD_CATALOG[currentMoodId];
}

export function useMascotMood(): MascotMoodState {
  const mood = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const decoded = useVaultUrl(mood.image, 'image/webp');
  return mood.image ? { ...mood, image: decoded } : mood;
}
