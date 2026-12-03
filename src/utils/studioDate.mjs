/**
 * Country/region-aware numeric date formatter for the Audio ToolZ StudioClock.
 * Respects the user's real OS/browser region (e.g. DD/MM/YYYY in France/Europe/UK,
 * MM/DD/YYYY in the US/Philippines, YYYY/MM/DD in Japan/Korea/China) regardless of
 * the in-app UI language toggle, while keeping clean studio "/" separators.
 */

const MDY_TIMEZONE_PREFIXES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Phoenix',
  'America/Anchorage',
  'America/Detroit',
  'America/Indiana/',
  'America/Kentucky/',
  'America/North_Dakota/',
  'America/Boise',
  'America/Juneau',
  'America/Sitka',
  'America/Yakutat',
  'America/Nome',
  'America/Adak',
  'Pacific/Honolulu',
  'Asia/Manila',
];

function isMonthFirstTimeZone(timeZone) {
  if (!timeZone || typeof timeZone !== 'string') return false;
  return MDY_TIMEZONE_PREFIXES.some(
    (prefix) => timeZone === prefix || timeZone.startsWith(prefix)
  );
}

/**
 * Resolves the best regional BCP-47 locale for date ordering from browser settings.
 */
export function resolveRegionalLocale(systemLocale, timeZone, appLang = 'fr') {
  const cleaned = typeof systemLocale === 'string' ? systemLocale.trim() : '';
  // If the OS/browser gives an explicit language+region tag (e.g. fr-FR, en-US, en-GB, fr-CA), trust it.
  if (/^[a-z]{2,3}[-_][a-z0-9]{2,4}/i.test(cleaned)) {
    return cleaned.replace('_', '-');
  }
  // If browser only gave bare language ("en", "fr") or nothing, use timezone first to distinguish US vs EU/UK.
  if (isMonthFirstTimeZone(timeZone)) {
    return 'en-US';
  }
  if (cleaned.toLowerCase() === 'fr') return 'fr-FR';
  if (cleaned.toLowerCase() === 'en') return 'en-GB';
  return appLang === 'en' ? 'en-GB' : 'fr-FR';
}

/**
 * Formats a Date into a compact numeric studio date (e.g. "01/12/2026" in France,
 * "12/01/2026" in the United States, "2026/12/01" in Japan).
 */
export function formatStudioDate(now = new Date(), systemLocale, timeZone, appLang = 'fr') {
  const locale = resolveRegionalLocale(systemLocale, timeZone, appLang);
  try {
    const parts = new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).formatToParts(now);

    const ordered = parts
      .filter((p) => p.type === 'day' || p.type === 'month' || p.type === 'year')
      .map((p) => p.value);

    if (ordered.length === 3) {
      return ordered.join('/');
    }
  } catch {
    // Fallback below if Intl rejects an unusual locale string
  }

  const dd = String(now.getDate()).padStart(2, '0');
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = String(now.getFullYear());
  return isMonthFirstTimeZone(timeZone) ? `${mo}/${dd}/${yyyy}` : `${dd}/${mo}/${yyyy}`;
}
