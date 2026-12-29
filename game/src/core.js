// Game rules. No DOM, no rendering: the state is plain JSON, so it can be
// saved, replayed, run by bots in tests, or moved to a server.

export const ROW = 4;            // riders in one row of the belt
export const SLOTS = 40;         // rows that fit on the belt
export const ENTRY = 24;         // belt position where the queue joins (0 is the gate)
export const BELT_SPEED = 4.2;   // rows per second
export const MAX_BAYS = 6;
export const TICK = 1 / 60;

export const WIDTH = 0.8;
export const SIZES = [
  { len: 1.3, rows: 2 },
  { len: 1.75, rows: 4 },
  { len: 2.3, rows: 6 },
];

// World plan: +x is right, +z is towards the player.
export const LOT = { x0: -4.75, x1: 4.75, z0: -1.4, z1: 9 };
export const LANE = { x: 5.35, top: -2.4, bottom: 9.65 };
export const BAY_Z = -4.35;
export const bayX = i => -3.75 + i * 1.5;

const DRIVE_SPEED = 13;
const LEAVE_TIME = 1.1;
const BOARD_TIME = 0.75;         // the last rider needs this long to reach the door

// ---------- geometry ----------

// Heading: 0 is up the screen, clockwise, in radians.
export const dirOf = a => ({ x: Math.sin(a), z: -Math.cos(a) });

const box = (b, pad = 0) => ({ x: b.x, z: b.z, a: b.a, hw: WIDTH / 2 + pad, hl: SIZES[b.size].len / 2 + pad });

// Separating-axis test for two oriented boxes.
export function overlaps(p, q) {
  const dx = q.x - p.x, dz = q.z - p.z;
  const reach = Math.hypot(p.hw, p.hl) + Math.hypot(q.hw, q.hl);
  if (dx * dx + dz * dz > reach * reach) return false;
  const pf = dirOf(p.a), qf = dirOf(q.a);
  const ps = { x: -pf.z, z: pf.x }, qs = { x: -qf.z, z: qf.x };
  const dot = (u, v) => Math.abs(u.x * v.x + u.z * v.z);
  for (const n of [pf, ps, qf, qs]) {
    const gap = Math.abs(dx * n.x + dz * n.z);
    if (gap >= p.hl * dot(pf, n) + p.hw * dot(ps, n) + q.hl * dot(qf, n) + q.hw * dot(qs, n)) return false;
  }
  return true;
}

export const collides = (bus, others, pad = 0) => others.some(o => overlaps(box(bus, pad), box(o)));

// The strip of ground that a bus sweeps when it drives straight out.
function corridor(bus) {
  const far = 20, d = dirOf(bus.a);
  return { x: bus.x + d.x * far / 2, z: bus.z + d.z * far / 2, a: bus.a, hw: WIDTH / 2 - 0.03, hl: far / 2 };
}

export const isClear = (bus, others) => {
  const c = corridor(bus);
  return !others.some(o => o !== bus && overlaps(c, box(o)));
};

// First bus in the way, and how far the tapped bus can roll before it touches.
export function firstBlocker(bus, others) {
  const c = corridor(bus), d = dirOf(bus.a);
  const inWay = others.filter(o => o !== bus && overlaps(c, box(o)));
  for (let dist = 0; dist < 16; dist += 0.05) {
    const moved = { ...bus, x: bus.x + d.x * dist, z: bus.z + d.z * dist };
    const hit = inWay.find(o => overlaps(box(moved), box(o)));
    if (hit) return { id: hit.id, dist: Math.max(0, dist - 0.05) };
  }
  return null;
}

// Corner points from the parking spot, around the lot, into the bay.
export function route(bus, bay) {
  const d = dirOf(bus.a), pts = [{ x: bus.x, z: bus.z }], bx = bayX(bay);
  const tx = d.x > 1e-6 ? (LANE.x - bus.x) / d.x : d.x < -1e-6 ? (-LANE.x - bus.x) / d.x : Infinity;
  const tz = d.z > 1e-6 ? (LANE.bottom - bus.z) / d.z : d.z < -1e-6 ? (LANE.top - bus.z) / d.z : Infinity;
  const t = Math.min(tx, tz), exit = { x: bus.x + d.x * t, z: bus.z + d.z * t };
  pts.push(exit);
  if (tx < tz) pts.push({ x: exit.x, z: LANE.top });
  else if (d.z > 0) {
    const side = exit.x < 0 ? -LANE.x : LANE.x;
    pts.push({ x: side, z: LANE.bottom }, { x: side, z: LANE.top });
  }
  pts.push({ x: bx, z: LANE.top }, { x: bx, z: BAY_Z });
  return pts;
}

const lengthOf = pts => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.z - pts[i].z), 0);

// ---------- game state ----------

export function createGame(level) {
  return {
    level: level.id,
    t: 0,
    belt: 0,                                        // distance moved, in rows
    slots: Array.from({ length: SLOTS }, (_, i) => level.rows[SLOTS - 1 - i] ?? -1),
    queue: level.rows.slice(SLOTS),
    buses: level.buses.map(b => ({ ...b, need: SIZES[b.size].rows, st: 'lot', bay: -1, t0: 0, t1: 0, air: false })),
    bays: Array(level.bays).fill(-1),
    status: 'play',                                 // play | won | jammed
    lifts: 1,
    extraBay: level.bays < MAX_BAYS,
    moves: 0,
  };
}

export const inLot = s => s.buses.filter(b => b.st === 'lot');
export const ridersLeft = s => s.buses.reduce((n, b) => n + b.need * ROW, 0);

// Belt position of slot i at whole step k, and the reverse.
export const slotAt = (pos, k) => (((pos - k) % SLOTS) + SLOTS) % SLOTS;

export function tap(s, id, { lift = false } = {}) {
  const bus = s.buses[id];
  if (s.status !== 'play' || !bus || bus.st !== 'lot') return { ok: false, why: 'idle' };
  const bay = s.bays.indexOf(-1);
  if (bay < 0) return { ok: false, why: 'full' };
  if (lift) {
    if (!s.lifts) return { ok: false, why: 'nolift' };
    s.lifts--;
  } else {
    const hit = firstBlocker(bus, inLot(s));
    if (hit) return { ok: false, why: 'blocked', ...hit };
  }
  bus.st = 'drive';
  bus.air = lift;
  bus.bay = bay;
  bus.t0 = s.t;
  bus.t1 = s.t + (lift ? 1.3 : 0.25 + lengthOf(route(bus, bay)) / DRIVE_SPEED);
  s.bays[bay] = id;
  s.moves++;
  return { ok: true, bay };
}

export function addBay(s) {
  if (!s.extraBay || s.status === 'won') return false;
  s.extraBay = false;
  s.bays.push(-1);
  s.status = 'play';
  return true;
}

// Advance one fixed tick. Returns what happened, for the view and the sound.
export function step(s, events = []) {
  if (s.status !== 'play') return events;
  s.t += TICK;

  for (const b of s.buses) {
    if (s.t < b.t1) continue;
    if (b.st === 'drive') {
      b.st = 'bay';
      events.push({ type: 'dock', id: b.id });
    } else if (b.st === 'bay' && b.need === 0) {
      b.st = 'leave';
      b.t0 = s.t;
      b.t1 = s.t + LEAVE_TIME;
      s.bays[b.bay] = -1;
      events.push({ type: 'leave', id: b.id });
    } else if (b.st === 'leave') b.st = 'gone';
  }

  const before = Math.floor(s.belt);
  s.belt += BELT_SPEED * TICK;
  const k = Math.floor(s.belt);
  if (k > before) {
    const gate = slotAt(0, k), c = s.slots[gate];
    if (c >= 0) {
      const bus = s.buses.filter(b => b.st === 'bay' && b.need > 0 && b.c === c).sort((a, b) => a.t1 - b.t1)[0];
      if (bus) {
        s.slots[gate] = -1;
        bus.need--;
        if (!bus.need) bus.t1 = s.t + BOARD_TIME;
        events.push({ type: 'board', id: bus.id, c });
      }
    }
    const entry = slotAt(ENTRY, k);
    if (s.slots[entry] < 0 && s.queue.length) {
      s.slots[entry] = s.queue.shift();
      events.push({ type: 'enter', slot: entry });
    }
    if (s.buses.every(b => b.need === 0)) {
      if (s.buses.every(b => b.st === 'gone')) {
        s.status = 'won';
        events.push({ type: 'won' });
      }
    } else if (isJammed(s)) {
      s.status = 'jammed';
      events.push({ type: 'jammed' });
    }
  }
  return events;
}

// No free bay, no parked bus can take a row that is on the belt, and no new row can join.
export function isJammed(s) {
  if (s.bays.includes(-1)) return false;
  if (s.queue.length && s.slots.includes(-1)) return false;
  return s.bays.every(id => {
    const b = s.buses[id];
    return b.st === 'bay' && b.need > 0 && !s.slots.includes(b.c);
  });
}

// Best next bus: clear road, and the most waiting riders that no parked bus already claims.
export function hint(s) {
  const lot = inLot(s), supply = {};
  for (const c of s.slots) if (c >= 0) supply[c] = (supply[c] ?? 0) + 1;
  for (const id of s.bays) if (id >= 0) supply[s.buses[id].c] = (supply[s.buses[id].c] ?? 0) - s.buses[id].need;
  let best = null, top = -Infinity;
  for (const b of lot) {
    if (!isClear(b, lot)) continue;
    const spare = (supply[b.c] ?? 0) - b.need;
    const score = spare >= 0 ? 100 - b.need + spare * 0.1 : spare;
    if (score > top) { top = score; best = b.id; }
  }
  return best;
}
