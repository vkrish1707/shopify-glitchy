import { LOT, SIZES, SLOTS, collides, dirOf, isClear } from './core.js';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CX = 0, CZ = (LOT.z0 + LOT.z1) / 2;
const SQUARE = [0, 90, 180, 270], DIAGONAL = [45, 135, 225, 315];
const tangent = (x, z) => { const a = Math.round((Math.atan2(x, -z) * 180 / Math.PI + 90) / 15) * 15; return [a, a + 180]; };
const radial = (x, z) => [Math.round((Math.atan2(x, -z) * 180 / Math.PI) / 15) * 15];

// Each shape: is this point inside, and which headings fit there. x and z are from the lot centre.
const SHAPES = {
  block: { in: (x, z) => Math.abs(x) < 3 && Math.abs(z) < 3.2, a: () => SQUARE },
  diamond: { in: (x, z) => Math.abs(x) / 5.8 + Math.abs(z) / 6.4 < 1, a: () => DIAGONAL },
  wheel: { in: (x, z) => { const r = Math.hypot(x, z); return r < 1.5 || (r > 1.9 && r < 5.2); }, a: (x, z) => Math.hypot(x, z) < 3.3 ? radial(x, z) : tangent(x, z) },
  heart: { in: (x, z) => { const u = x / 4.1, v = -(z - 0.4) / 4.4; return (u * u + v * v - 1) ** 3 - u * u * v ** 3 < 0; }, a: () => SQUARE },
  arrow: { in: (x, z) => z > Math.abs(x) * 0.9 - 4.8 && z < Math.abs(x) * 0.5 + 2.6, a: x => x < 0 ? [45, 225, 315] : [315, 135, 45] },
  bowtie: { in: (x, z) => Math.abs(x) > Math.abs(z) * 0.55 - 0.7, a: (x, z) => Math.abs(z) > 2.6 ? [90, 270] : SQUARE },
  core: { in: () => true, a: (x, z) => Math.hypot(x, z) < 2.5 ? DIAGONAL : SQUARE },
  full: { in: () => true, a: () => SQUARE },
};

// colors: palette size. active: how many colours arrive at the same time (fewer is harder,
// because the lot offers colours that have no riders yet). mix: how far rows are scrambled.
export const LEVELS = [
  { name: 'First stop', shape: 'block', colors: 3, active: 3, hold: 2, count: 9, mix: 3, bays: 5, seed: 1 },
  { name: 'Side streets', shape: 'diamond', colors: 4, active: 3, hold: 2, count: 16, mix: 5, bays: 5, seed: 101 },
  { name: 'Roundabout', shape: 'wheel', colors: 5, active: 3, hold: 3, count: 24, mix: 6, bays: 5, seed: 201 },
  { name: 'Sweetheart', shape: 'heart', colors: 6, active: 3, hold: 3, count: 28, mix: 6, bays: 5, seed: 313 },
  { name: 'One way', shape: 'arrow', colors: 7, active: 2, hold: 3, count: 28, mix: 6, bays: 5, seed: 417 },
  { name: 'Bow tie', shape: 'bowtie', colors: 8, active: 2, hold: 3, count: 34, mix: 8, bays: 5, seed: 512 },
  { name: 'Crossfire', shape: 'core', colors: 8, active: 2, hold: 4, count: 38, mix: 6, bays: 5, seed: 635 },
  { name: 'Rush hour', shape: 'full', colors: 8, active: 2, hold: 4, count: 42, mix: 6, bays: 5, seed: 734 },
  { name: 'Big wheel', shape: 'wheel', colors: 8, active: 2, hold: 4, count: 40, mix: 6, bays: 5, seed: 816 },
  { name: 'Broken heart', shape: 'heart', colors: 8, active: 2, hold: 4, count: 40, mix: 6, bays: 4, seed: 935 },
  { name: 'Diamond lane', shape: 'diamond', colors: 8, active: 2, hold: 4, count: 40, mix: 8, bays: 4, seed: 1011 },
  { name: 'Gridlock', shape: 'core', colors: 8, active: 2, hold: 4, count: 46, mix: 8, bays: 4, seed: 1101 },
];

const shuffle = (list, rand) => {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};

// Buses are placed in reverse: every new bus must be able to drive out past those
// already there. So the lot can always be emptied, whatever order the player picks.
function park(def, rand) {
  const shape = SHAPES[def.shape], spots = [];
  for (let x = LOT.x0 + 0.4; x <= LOT.x1 - 0.4; x += 0.27)
    for (let z = LOT.z0 + 0.4; z <= LOT.z1 - 0.4; z += 0.27) {
      const dx = x - CX, dz = z - CZ;
      if (shape.in(dx, dz)) spots.push({ x, z, key: Math.hypot(dx, dz) + rand() * 1.1 });
    }
  spots.sort((a, b) => a.key - b.key);
  const placed = [];
  for (const size of [2, 1, 0, 1, 0]) {
    const cap = placed.length + Math.ceil(def.count * [0.3, 0.45, 0.6][2 - size]);
    for (const p of spots) {
      if (placed.length >= def.count || placed.length >= cap) break;
      for (const deg of shuffle([...shape.a(p.x - CX, p.z - CZ)], rand)) {
        const bus = { x: p.x, z: p.z, a: deg * Math.PI / 180, size };
        const d = dirOf(bus.a), h = SIZES[size].len / 2;
        const ex = Math.abs(d.x) * h + Math.abs(d.z) * 0.4, ez = Math.abs(d.z) * h + Math.abs(d.x) * 0.4;
        if (bus.x - ex < LOT.x0 || bus.x + ex > LOT.x1 || bus.z - ez < LOT.z0 || bus.z + ez > LOT.z1) continue;
        if (collides(bus, placed, 0.07) || !isClear(bus, placed)) continue;
        placed.push(bus);
        break;
      }
    }
  }
  return placed;
}

export function buildLevel(n) {
  const def = LEVELS[n] ?? {
    name: 'Night shift ' + (n - LEVELS.length + 1),
    shape: ['core', 'full', 'bowtie', 'wheel', 'heart', 'diamond', 'arrow'][n % 7],
    colors: 8, active: 2, hold: 4, count: 46, mix: 8, bays: 4, seed: 1000 + n * 17,
  };
  const rand = rng(def.seed);
  // Keep the fullest of a few layouts.
  const lots = Array.from({ length: 8 }, () => park(def, rand));
  const buses = lots.reduce((a, b) => (b.length > a.length ? b : a)).map((b, id) => ({ id, c: 0, ...b }));

  // Play the lot once in a random legal order. Colours and riders follow that order.
  const left = [...buses], order = [];
  while (left.length) {
    const free = left.filter(b => isClear(b, left));
    const pick = free[Math.floor(rand() * free.length)];
    order.push(pick);
    left.splice(left.indexOf(pick), 1);
  }
  // Colours come in phases: a few are active, and one is swapped after every `hold` buses.
  const resting = shuffle(Array.from({ length: def.colors }, (_, i) => i), rand);
  const active = resting.splice(0, def.active);
  const rows = [];
  order.forEach((b, i) => {
    b.c = active[Math.floor(rand() * active.length)];
    for (let r = 0; r < SIZES[b.size].rows; r++) rows.push(b.c);
    if ((i + 1) % (def.hold) === 0 && resting.length) {
      resting.push(active.shift());
      active.push(resting.shift());
    }
  });
  // Mix rows, but only over a distance shorter than the belt, so the order above stays winnable.
  const span = Math.min(def.mix, SLOTS - 8);
  const mixed = rows.map((c, i) => ({ c, key: i + rand() * span })).sort((a, b) => a.key - b.key).map(r => r.c);
  return { ...def, id: n, buses, rows: mixed, solution: order.map(b => b.id) };
}
