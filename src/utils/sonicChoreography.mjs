/**
 * Timing, escalating monologue sequence, & ankle-pivot constants for the 60-second
 * idle Sonic-style ZØNYX animation:
 *   1. Walks in from left screen edge (walk1 <-> walk2)
 *   2. Plants right palm flush against the left screen wall, leans casually looking down
 *   3. Smoothly taps ONLY his outer foot around the exact circular ankle hinge (0% body jitter)
 *   4. Advances in strict order of escalating annoyance (19 lines), ending on the
 *      developer foot-fetish secret before looping cleanly back to line 1
 *   5. Immediately turns around (scaleX(-1)) and walks off left on any mouse/key activity
 */

export const IDLE_TRIGGER_MS = 60_000;
export const WALK_ENTER_MS = 950;
export const WALK_LEAVE_MS = 740;
export const WALK_STEP_ENTER_MS = 155;
export const WALK_STEP_LEAVE_MS = 115;
export const SPEECH_BUBBLE_DELAY_MS = 850;
export const SPEECH_BUBBLE_SHOW_MS = 7_000;
export const SPEECH_BUBBLE_GAP_MS = 2_000;
export const SPEECH_BUBBLE_LOOP_GAP_MS = 4_000;

export const IDLE_MONOLOGUE = [
  // 1-4: Polite curiosity & gentle nudge
  {
    id: 'anyone-there',
    fr: 'Il y a quelqu’un ?',
    en: 'Anyone there?',
  },
  {
    id: 'back-to-music',
    fr: 'Oh oh, on se remet à la musique !',
    en: 'Hey hey, back to the music!',
  },
  {
    id: 'no-inspiration',
    fr: 'Tu es en panne d’inspiration, mon pote ?',
    en: 'Out of inspiration, buddy?',
  },
  {
    id: 'how-many-eggs',
    fr: 'Au fait, tu as trouvé combien d’Easter Eggs ?',
    en: 'By the way, how many Easter Eggs have you found so far?',
  },
  // 5-8: Playful guesses about why you disappeared
  {
    id: 'share-food',
    fr: 'Si t’es en train de manger devant ton écran, fais croquer !',
    en: 'If you’re eating in front of your screen, share a bite!',
  },
  {
    id: 'pizza-door',
    fr: 'C’est quoi ton excuse ?\nUne pizza a toqué à la porte ?',
    en: 'What’s your excuse?\nDid a pizza knock on the door?',
  },
  {
    id: 'walk-dog',
    fr: 'Encore un qui est parti promener son chien sans prévenir.',
    en: 'Another one who went to walk the dog without saying a word.',
  },
  {
    id: 'poop-break',
    fr: 'T’es parti faire caca ?',
    en: 'Did you go take a poop?',
  },
  // 9-13: Boredom & cheeky small talk
  {
    id: 'bored',
    fr: 'Je m’ennuie…',
    en: 'I’m bored…',
  },
  {
    id: 'blinking-clock',
    fr: 'Ça ne t’ennuie pas, toi, cette horloge en haut qui clignote ?',
    en: 'Doesn’t that blinking clock up there bother you?',
  },
  {
    id: 'night-news',
    fr: 'Tu as vu les infos ?\nCe soir, il va faire nuit !',
    en: 'Did you see the news?\nTonight, it’s going to get dark!',
  },
  {
    id: 'admiring-me',
    fr: 'Si ça se trouve,\ntu es en train de m’admirer…',
    en: 'Wait a second…\nAre you just sitting there admiring me?',
  },
  {
    id: 'handsome',
    fr: 'Je sais que je suis beau gosse.',
    en: 'I know I’m ridiculously good-looking.',
  },
  // 14-16: Growing annoyance & threats
  {
    id: 'electricity-bill',
    fr: 'Moi je pense à ta facture d’électricité, mon ami.',
    en: 'I’m just thinking about your electricity bill, my friend.',
  },
  {
    id: 'like-making-me-wait',
    fr: 'Ça te plaît de me faire attendre, hein ?',
    en: 'You enjoy keeping me waiting, huh?',
  },
  {
    id: 'roam-windows',
    fr: 'Je vais sortir de la fenêtre et me balader dans ton Windows.',
    en: 'I’m about to climb out of this window and roam around your Windows.',
  },
  // 17-19: Totally fed up -> ultimate petty revenge reveal before looping back to #1
  {
    id: 'tired-of-waiting',
    fr: 'Bon allez, j’en ai marre d’attendre.',
    en: 'Alright, I’m officially tired of waiting.',
  },
  {
    id: 'go-to-bed',
    fr: 'S’il n’y a personne, moi je vais me coucher.',
    en: 'If nobody’s here, I’m going to bed.',
  },
  {
    id: 'dev-secret',
    fr: 'J’ai un secret :\nmon développeur est un fétichiste des pieds,\nmais tu ne le dis à personne !',
    en: 'Got a secret:\nmy developer has a foot fetish,\njust don’t tell anyone!',
  },
];

// Exact ankle pivot in percentage coordinates of the aligned 320x320 wall-lean sprite
export const WALL_ANKLE_PIVOT = {
  xPct: (140 / 320) * 100,
  yPct: (290 / 320) * 100,
};
