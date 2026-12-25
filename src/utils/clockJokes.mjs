/**
 * Bilingual random quips triggered when clicking the Audio ToolZ studio clock.
 * Uses a non-repeating shuffle bag so the user hears every line before cycling,
 * and never gets the exact same joke twice in a row.
 */

export const CLOCK_JOKES = [
  {
    id: 'hurry',
    fr: 'Qu’est-ce qu’il y a ? Tu es pressé ?',
    en: 'What’s up? In a hurry?',
  },
  {
    id: 'date',
    fr: 'Tu as un rendez-vous ?',
    en: 'Got a hot date or something?',
  },
  {
    id: 'useless',
    fr: 'Tu sais que ça sert à rien de cliquer sur l’horloge ?',
    en: 'You know clicking the clock does literally nothing, right?',
  },
  {
    id: 'not-a-toy',
    fr: 'Ceci n’est pas un jouet.',
    en: 'This is not a toy.',
  },
  {
    id: 'tickles',
    fr: 'Arrête, tu me chatouilles !',
    en: 'Hey, stop! That tickles!',
  },
  {
    id: 'focus-music',
    fr: 'Concentre-toi sur la musique.',
    en: 'Focus on the music.',
  },
  {
    id: 'how-do-you-feel',
    fr: 'Tu as cliqué… du coup tu te sens comment ?',
    en: 'You clicked it… so how do you feel now?',
  },
  {
    id: 'click-on-you',
    fr: 'Ça te plairait que je te clique dessus ?',
    en: 'How would you like it if I clicked on you?',
  },
  {
    id: 'easter-eggs',
    fr: 'Tu sais que le logiciel est truffé d’Easter Eggs ?',
    en: 'You know this app is packed with Easter Eggs, right?',
  },
  {
    id: 'time-passes',
    fr: 'Spoiler : le temps passe même si tu ne cliques pas.',
    en: 'Spoiler: time still passes even if you don’t click.',
  },
  {
    id: 'not-play',
    fr: 'Hé ! Je ne suis pas un bouton Play.',
    en: 'Hey! I’m not a Play button.',
  },
  {
    id: 'master-itself',
    fr: 'Ton mix ne va pas se masteriser tout seul !',
    en: 'Your mix isn’t going to master itself!',
  },
  {
    id: 'sneak-bass',
    fr: 'Encore un clic et j’ajoute +12 dB de basse en traître.',
    en: 'One more click and I’m sneaking +12 dB of bass onto your track.',
  },
  {
    id: 'hold-horses',
    fr: 'Minute papillon, j’affiche déjà les secondes !',
    en: 'Hold your horses, I’m already showing the seconds!',
  },
  {
    id: 'zonyx-watching',
    fr: 'ZØNYX te regarde cliquer dans le vide…',
    en: 'ZØNYX is watching you click on thin air…',
  },
  {
    id: 'rewind-cut',
    fr: 'Non, je ne peux pas remonter le temps sur ce mauvais cut.',
    en: 'Nope, I can’t turn back time on that bad cut.',
  },
  {
    id: 'atomic-quartz',
    fr: 'Attention, tu vas dérégler mon quartz atomique.',
    en: 'Careful, you’re going to throw off my atomic quartz.',
  },
  {
    id: 'drop-a-hit',
    fr: 'C’est l’heure de sortir un tube, pas de m’embêter.',
    en: 'It’s time to drop a hit, not poke the clock.',
  },
  {
    id: 'bpm-or-poking',
    fr: 'Tu cherches un BPM ou tu m’espionnes ?',
    en: 'Looking for a BPM or just poking me?',
  },
  {
    id: 'pizza-timer',
    fr: 'Promis, je ne sonne pas quand ta pizza est prête.',
    en: 'I promise I won’t beep when your pizza is ready.',
  },
  {
    id: 'zero-productivity',
    fr: 'Clic détecté. Productivité : 0 %.',
    en: 'Click detected. Productivity: 0%.',
  },
  {
    id: 'counting-ms',
    fr: 'Chut… je compte les millisecondes, tu me fais perdre le fil !',
    en: 'Shh… I’m counting milliseconds, you’re making me lose track!',
  },
  {
    id: 'scope-hint',
    fr: 'Tu as essayé de cliquer à gauche et à droite sur l’oscillo ? Je dis ça…',
    en: 'Ever tried clicking left and right on the scope? Just saying…',
  },
  {
    id: 'work-in-peace',
    fr: 'Zéro bug ici, juste une horloge qui veut travailler tranquille.',
    en: 'Zero bugs here, just a clock trying to do its job in peace.',
  },
];

function shuffleIndices(length, rng) {
  const arr = Array.from({ length }, (_, idx) => idx);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Creates a non-repeating random joke deck.
 * Every joke in CLOCK_JOKES is shown once before reshuffling, and the first
 * entry of a fresh cycle is guaranteed never to repeat the previous joke.
 */
export function createClockJokeDeck(rng = Math.random, items = CLOCK_JOKES) {
  let queue = [];
  let lastId = null;

  const refill = () => {
    const order = shuffleIndices(items.length, rng);
    if (order.length > 1 && lastId !== null && items[order[0]].id === lastId) {
      const swapWith = 1 + Math.floor(rng() * (order.length - 1));
      const tmp = order[0];
      order[0] = order[swapWith];
      order[swapWith] = tmp;
    }
    queue = order;
  };

  return {
    next() {
      if (items.length === 0) return null;
      if (queue.length === 0) refill();
      const nextIndex = queue.shift();
      const joke = items[nextIndex];
      lastId = joke.id;
      return joke;
    },
    size: items.length,
  };
}
