import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOCK_JOKES, createClockJokeDeck } from './clockJokes.mjs';

test('CLOCK_JOKES contains all user lines plus original studio quips in both FR and EN', () => {
  assert.ok(CLOCK_JOKES.length >= 20, `expected >= 20 jokes, got ${CLOCK_JOKES.length}`);
  const ids = new Set();
  for (const joke of CLOCK_JOKES) {
    assert.ok(joke.id && !ids.has(joke.id), `duplicate or empty id: ${joke.id}`);
    ids.add(joke.id);
    assert.ok(joke.fr.trim().length > 0, `empty fr text for ${joke.id}`);
    assert.ok(joke.en.trim().length > 0, `empty en text for ${joke.id}`);
    assert.ok(!joke.fr.includes('\u2014'), `em-dash forbidden in fr: ${joke.id}`);
    assert.ok(!joke.en.includes('\u2014'), `em-dash forbidden in en: ${joke.id}`);
  }
});

test('createClockJokeDeck visits every joke once before repeating and avoids boundary duplicates', () => {
  let seed = 42;
  const seededRng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const deck = createClockJokeDeck(seededRng);
  const firstCycle = [];
  for (let i = 0; i < CLOCK_JOKES.length; i += 1) {
    firstCycle.push(deck.next());
  }
  assert.equal(new Set(firstCycle.map((j) => j.id)).size, CLOCK_JOKES.length);

  // Even with a deterministic rng that tries to keep the same order, boundary never repeats
  let prev = firstCycle[firstCycle.length - 1];
  for (let i = 0; i < CLOCK_JOKES.length * 3; i += 1) {
    const cur = deck.next();
    assert.notEqual(cur.id, prev.id, 'consecutive duplicate joke detected');
    prev = cur;
  }
});
