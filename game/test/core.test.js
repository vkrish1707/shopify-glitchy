import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/core.js';
import { LEVELS, buildLevel, rng } from '../src/levels.js';

const { createGame, step, tap, hint, inLot, isClear, addBay } = core;

// Runs a level. `next` returns the bus to send, or null to wait.
function play(level, next) {
  const s = createGame(level);
  for (let i = 0; s.status === 'play' && i < 60 * 1200; i++) {
    if (i % 6 === 0 && s.bays.includes(-1)) {
      const id = next(s);
      if (id != null) assert.equal(tap(s, id).ok, true);
    }
    step(s);
  }
  return s;
}
const everyLevel = Array.from({ length: LEVELS.length + 10 }, (_, i) => buildLevel(i));

test('levels: no overlap, and riders match seats for each colour', () => {
  for (const l of everyLevel) {
    l.buses.forEach((b, i) => assert.equal(core.collides(b, l.buses.slice(i + 1)), false, `level ${l.id} bus ${i}`));
    const seats = {}, riders = {};
    for (const b of l.buses) seats[b.c] = (seats[b.c] ?? 0) + core.SIZES[b.size].rows;
    for (const c of l.rows) riders[c] = (riders[c] ?? 0) + 1;
    assert.deepEqual(riders, seats);
  }
});

test('levels: the same number always gives the same level', () => {
  assert.deepEqual(buildLevel(7), buildLevel(7));
});

test('levels: the stored solution wins every level without a power-up', () => {
  for (const l of everyLevel) {
    let i = 0;
    const s = play(l, g => (g.bays.every(b => b < 0) ? l.solution[i++] : null));
    assert.equal(s.status, 'won', `level ${l.id}`);
    assert.equal(core.ridersLeft(s), 0);
  }
});

test('lot: while buses remain, at least one can leave, in any order', () => {
  for (const l of everyLevel) {
    const rand = rng(l.id + 5);
    let left = [...l.buses];
    while (left.length) {
      const free = left.filter(b => isClear(b, left));
      assert.ok(free.length, `level ${l.id}`);
      const go = free[Math.floor(rand() * free.length)];
      left = left.filter(b => b !== go);
    }
  }
});

test('tap: a blocked bus stays and reports the blocker; lift ignores it once', () => {
  const s = createGame(buildLevel(7)), lot = inLot(s);
  const [a, b] = lot.filter(x => !isClear(x, lot));
  const r = tap(s, a.id);
  assert.equal(r.why, 'blocked');
  assert.notEqual(r.id, a.id);
  assert.equal(a.st, 'lot');
  assert.equal(tap(s, a.id, { lift: true }).ok, true);
  assert.equal(tap(s, b.id, { lift: true }).why, 'nolift');
});

test('jam: full bays with no matching riders end the run, and one extra bay revives it', () => {
  const s = createGame(buildLevel(7));
  s.slots.fill(7);
  s.buses.forEach(b => { b.c = 0; });
  for (let i = 0; i < 5; i++) { const lot = inLot(s); tap(s, lot.find(b => isClear(b, lot)).id); }
  for (let i = 0; i < 600; i++) step(s);
  assert.equal(s.status, 'jammed');
  assert.equal(addBay(s), true);
  assert.equal(s.status, 'play');
  assert.equal(addBay(s), false);
});

test('save: a run that goes through JSON continues the same', () => {
  const a = createGame(buildLevel(3));
  tap(a, hint(a));
  for (let i = 0; i < 200; i++) step(a);
  const b = JSON.parse(JSON.stringify(a));
  for (let i = 0; i < 400; i++) { step(a); step(b); }
  assert.deepEqual(a, b);
});

test('balance: win rate of a careless and a careful bot', t => {
  for (const l of everyLevel.slice(0, LEVELS.length)) {
    let careless = 0;
    for (let k = 0; k < 20; k++) {
      const rand = rng(k * 7 + 1);
      careless += play(l, s => {
        const lot = inLot(s), free = lot.filter(b => isClear(b, lot));
        return free.length ? free[Math.floor(rand() * free.length)].id : null;
      }).status === 'won';
    }
    const careful = play(l, s => hint(s));
    t.diagnostic(`${l.name}: ${l.buses.length} buses, ${l.rows.length * 4} riders, careless ${careless * 5}%, hints ${careful.status} in ${Math.round(careful.t)}s`);
  }
});
