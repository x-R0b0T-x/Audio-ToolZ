/**
 * 24-hour local-time Tamagotchi schedule for ZØNYX.
 * Uses the user's local clock (Date#getHours / Date#getMinutes) so ZØNYX
 * naturally matches morning, meals, evening, and late night in every timezone.
 *
 * Continuous gap-free schedule (00:00 -> 23:59):
 *  - 00:00 - 00:59 : midnight-awake   (bâille en s'étirant : "Tu ne dors toujours pas ?")
 *  - 01:00 - 05:59 : night-candle     (yeux mi-clos, bonnet de nuit, bougie)
 *  - 06:00 - 06:59 : morning-stretch  (s'étire avec bonnet de nuit)
 *  - 07:00 - 07:59 : morning-coffee   (tasse de café)
 *  - 08:00 - 11:59 : normal           (session studio normale)
 *  - 12:00 - 12:29 : lunch-sandwich   (sandwich entre les mains)
 *  - 12:30 - 18:59 : normal           (session studio normale)
 *  - 19:00 - 19:59 : dinner-plate     (couteau, fourchette et assiette)
 *  - 20:00 - 22:59 : normal           (session studio normale)
 *  - 23:00 - 23:59 : late-yawn        (bâille en s'étirant : "Bon, il se fait tard...")
 */

export const MASCOT_SCHEDULE_BOUNDARIES = [
  { startMinute: 0, mood: 'midnight-awake' },
  { startMinute: 1 * 60, mood: 'night-candle' },
  { startMinute: 6 * 60, mood: 'morning-stretch' },
  { startMinute: 7 * 60, mood: 'morning-coffee' },
  { startMinute: 8 * 60, mood: 'normal' },
  { startMinute: 12 * 60, mood: 'lunch-sandwich' },
  { startMinute: 12 * 60 + 30, mood: 'normal' },
  { startMinute: 19 * 60, mood: 'dinner-plate' },
  { startMinute: 20 * 60, mood: 'normal' },
  { startMinute: 23 * 60, mood: 'late-yawn' },
];

export function resolveMascotMoodId(date = new Date()) {
  const minuteOfDay = date.getHours() * 60 + date.getMinutes();
  let current = MASCOT_SCHEDULE_BOUNDARIES[0].mood;
  for (const slot of MASCOT_SCHEDULE_BOUNDARIES) {
    if (minuteOfDay >= slot.startMinute) {
      current = slot.mood;
    } else {
      break;
    }
  }
  return current;
}

export function getMsUntilNextMascotMoodChange(date = new Date()) {
  const minuteOfDay = date.getHours() * 60 + date.getMinutes();
  const currentMood = resolveMascotMoodId(date);

  let nextStartMinute = 24 * 60;
  for (const slot of MASCOT_SCHEDULE_BOUNDARIES) {
    if (slot.startMinute > minuteOfDay && slot.mood !== currentMood) {
      nextStartMinute = slot.startMinute;
      break;
    }
  }

  // If we wrap past midnight while staying in 'late-yawn', next transition is 01:00 tomorrow.
  if (nextStartMinute === 24 * 60 && MASCOT_SCHEDULE_BOUNDARIES[0].mood === currentMood) {
    nextStartMinute = 24 * 60 + MASCOT_SCHEDULE_BOUNDARIES[1].startMinute;
  }

  const elapsedMsInDay =
    minuteOfDay * 60 * 1000 + date.getSeconds() * 1000 + date.getMilliseconds();
  const targetMs = nextStartMinute * 60 * 1000;
  return Math.max(1000, targetMs - elapsedMsInDay + 250);
}
