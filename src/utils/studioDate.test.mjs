import test from 'node:test';
import assert from 'node:assert/strict';
import { formatStudioDate, resolveRegionalLocale } from './studioDate.mjs';

test('formatStudioDate formats day/month/year in France & UK and month/day/year in US', () => {
  const sample = new Date(2026, 11, 1, 15, 30, 0); // December 1, 2026

  assert.equal(formatStudioDate(sample, 'fr-FR', 'Europe/Paris', 'fr'), '01/12/2026');
  assert.equal(formatStudioDate(sample, 'fr-FR', 'Europe/Paris', 'en'), '01/12/2026');
  assert.equal(formatStudioDate(sample, 'en-GB', 'Europe/London', 'en'), '01/12/2026');
  assert.equal(formatStudioDate(sample, 'de-DE', 'Europe/Berlin', 'en'), '01/12/2026');

  assert.equal(formatStudioDate(sample, 'en-US', 'America/New_York', 'en'), '12/01/2026');
  assert.equal(formatStudioDate(sample, 'en-US', 'America/Los_Angeles', 'fr'), '12/01/2026');
  assert.equal(formatStudioDate(sample, 'en-PH', 'Asia/Manila', 'en'), '12/01/2026');
});

test('formatStudioDate falls back to timezone when locale omits country code', () => {
  const sample = new Date(2026, 3, 25, 10, 0, 0); // April 25, 2026

  assert.equal(resolveRegionalLocale('en', 'America/Chicago', 'en'), 'en-US');
  assert.equal(formatStudioDate(sample, 'en', 'America/Chicago', 'en'), '04/25/2026');

  assert.equal(resolveRegionalLocale('fr', 'Europe/Paris', 'fr'), 'fr-FR');
  assert.equal(formatStudioDate(sample, 'fr', 'Europe/Paris', 'fr'), '25/04/2026');
});
