// Draws a core.js state with three.js. Reads the state, never changes it.
import * as THREE from '../vendor/three.module.min.js';
import { BAY_Z, LANE, LOT, ROW, SLOTS, SIZES, ENTRY, MAX_BAYS, bayX, dirOf, route } from './core.js';
import { COLORS, busGeometry, houseGeometry, kioskGeometry, merge, riderGeometry, slab, treeGeometry } from './models.js';

// The belt is a stadium: two straights joined by two half circles. p = 0 is the gate.
const R = 1.9, PITCH = 0.5, PERIM = SLOTS * PITCH, STRAIGHT = (PERIM - 2 * Math.PI * R) / 2, LOOP_Z = -8.75;
const HALF = STRAIGHT / 2, ARC = Math.PI * R, BELT_W = 1.62;

export function beltPoint(p, side = 0) {
  let s = (((p * PITCH) % PERIM) + PERIM) % PERIM;
  const r = R + side;
  const bend = (cx, a) => ({ x: cx + Math.sin(a) * r, z: LOOP_Z + Math.cos(a) * r, a });
  if (s < HALF) return { x: -s, z: LOOP_Z + r, a: 0 };
  s -= HALF;
  if (s < ARC) return bend(-HALF, -s / R);
  s -= ARC;
  if (s < STRAIGHT) return { x: -HALF + s, z: LOOP_Z - r, a: Math.PI };
  s -= STRAIGHT;
  if (s < ARC) return bend(HALF, Math.PI - s / R);
  return { x: HALF - (s - ARC), z: LOOP_Z + r, a: 0 };
}

// Riders that wait for the belt stand on a road that comes in from the right.
const QUEUE = { x: 3.05, z: LOOP_Z - R - 1.35, dx: 0.9, dz: -0.436, show: 26 };
const queuePoint = (i, side) => ({ x: QUEUE.x + QUEUE.dx * i * PITCH + QUEUE.dz * side, z: QUEUE.z + QUEUE.dz * i * PITCH - QUEUE.dx * side });
const lane = j => (j - (ROW - 1) / 2) * 0.385;

const ease = t => t * t * (3 - 2 * t);
// Constant speed with a soft start and stop.
const glide = (t, a = 0.15) => (t < a ? t * t / (2 * a) : t > 1 - a ? 1 - a - (1 - t) ** 2 / (2 * a) : t - a / 2) / (1 - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MAX_RIDERS = SLOTS * ROW + QUEUE.show * ROW + 160;

// Path with rounded corners, as a curve with even speed.
function smooth(pts) {
  const path = new THREE.CurvePath(), v = p => new THREE.Vector3(p.x, 0, p.z);
  let from = v(pts[0]);
  for (let i = 1; i < pts.length - 1; i++) {
    const c = v(pts[i]), a = v(pts[i - 1]), b = v(pts[i + 1]);
    const r = Math.min(0.9, c.distanceTo(a) * 0.49, c.distanceTo(b) * 0.49);
    if (r < 0.02) continue;
    const p = c.clone().add(a.sub(c).setLength(r)), q = c.clone().add(b.sub(c).setLength(r));
    path.add(new THREE.LineCurve3(from, p));
    path.add(new THREE.QuadraticBezierCurve3(p, c, q));
    from = q;
  }
  path.add(new THREE.LineCurve3(from, v(pts.at(-1))));
  path.curves = path.curves.filter(c => c.getLength() > 1e-4);
  return path;
}

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#a8dc86');
    this.camera = new THREE.PerspectiveCamera(24, 1, 1, 200);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#d9c8e8', 1.75));
    const sun = new THREE.DirectionalLight('#fff4dc', 1.9);
    sun.position.set(-9, 22, 6);
    sun.target.position.set(0, 0, -1.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 60 });
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    this.scene.add(sun, sun.target);

    this.paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 });
    this.matte = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.riders = new THREE.InstancedMesh(riderGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }), MAX_RIDERS);
    this.riders.castShadow = true;
    this.riders.receiveShadow = true;
    this.riders.frustumCulled = false;
    this.riders.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.riders);
    this.palette = COLORS.map(c => new THREE.Color(c.hex));

    this.bits = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.03, 0.17), new THREE.MeshLambertMaterial(), 240);
    this.bits.frustumCulled = false;
    this.scene.add(this.bits);
    this.confetti = [];
    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.2, 1), new THREE.MeshLambertMaterial({ color: '#ffffff' }), 60);
    this.puffs.frustumCulled = false;
    this.scene.add(this.puffs);
    this.smoke = [];

    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }));
    this.ring.renderOrder = 5;
    this.ring.visible = false;
    this.scene.add(this.ring);

    this.buses = new Map();
    this.walkers = [];
    this.entering = new Map();
    this.bumps = new Map();
    this.queueShift = 0;
    this.clock = 0;
    this.geometries = new Map();
    this.buildWorld();
  }

  flat(shape, colour, y) {
    const g = new THREE.ShapeGeometry(shape, 24).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: colour }));
    m.position.y = y;
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }

  buildWorld() {
    const rect = (x0, z0, x1, z1, r = 0) => {
      const s = new THREE.Shape(), a = -z1, b = -z0;
      if (!r) return s.moveTo(x0, a).lineTo(x1, a).lineTo(x1, b).lineTo(x0, b).closePath();
      return s.moveTo(x0 + r, a).lineTo(x1 - r, a).quadraticCurveTo(x1, a, x1, a + r).lineTo(x1, b - r)
        .quadraticCurveTo(x1, b, x1 - r, b).lineTo(x0 + r, b).quadraticCurveTo(x0, b, x0, b - r).lineTo(x0, a + r).quadraticCurveTo(x0, a, x0 + r, a);
    };
    const stadium = (w, Type = THREE.Shape) => {
      const s = new Type(), n = 120;
      for (let i = 0; i <= n; i++) { const p = beltPoint(i / n * SLOTS, w); s[i ? 'lineTo' : 'moveTo'](p.x, -p.z); }
      return s;
    };
    const G = { grass: '#a8dc86', plaza: '#ffe3cf', tile: '#f9d3bb', road: '#5b6390', belt: '#474e78', lot: '#efe9f2', line: '#ffffff' };
    this.flat(rect(-90, -90, 90, 90), G.grass, 0);
    this.flat(rect(-7.2, -14.6, 7.2, -5.2, 0.8), G.plaza, 0.01);
    const tiles = [];
    for (let x = -6.6; x < 7; x += 1.2) for (let z = -14; z < -5.4; z += 1.2)
      if ((Math.round(x / 1.2) + Math.round(z / 1.2)) % 2 === 0) tiles.push([new THREE.PlaneGeometry(1.2, 1.2).rotateX(-Math.PI / 2), G.tile, x, 0.015, z]);
    const tileMesh = new THREE.Mesh(merge(tiles), this.matte);
    tileMesh.receiveShadow = true;
    this.scene.add(tileMesh);

    // Road: the bay apron and the lane that runs around the lot, open to both sides.
    this.flat(rect(-90, -6.1, 90, -1.7), G.road, 0.02);
    this.flat(rect(-6.1, -6.1, 6.1, 10.4, 0.7), G.road, 0.022);
    this.flat(rect(LOT.x0 - 0.1, LOT.z0 - 0.15, LOT.x1 + 0.1, LOT.z1 + 0.1, 0.35), G.lot, 0.03);
    const dashes = [];
    for (let x = -60; x < 60; x += 1.4) if (Math.abs(x) > 6.6) dashes.push([new THREE.PlaneGeometry(0.7, 0.1).rotateX(-Math.PI / 2), '#aeb4d6', x, 0.03, -3.9]);
    this.scene.add(new THREE.Mesh(merge(dashes), this.matte));

    // Belt with raised kerbs. The outer kerb is open at the gate.
    const beltShape = stadium(BELT_W / 2 + 0.08);
    beltShape.holes.push(stadium(-BELT_W / 2 - 0.08, THREE.Path));
    this.flat(beltShape, G.belt, 0.05);
    const kerb = (from, to, side, close) => {
      const pts = [];
      for (let p = from; p <= to + 1e-6; p += 0.25) { const q = beltPoint(p, side); pts.push(new THREE.Vector3(q.x, 0.1, q.z)); }
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(close ? pts.slice(0, -1) : pts, close), 160, 0.085, 6, close);
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: '#ffffff' }));
      m.castShadow = true;
      this.scene.add(m);
    };
    kerb(0, SLOTS, -BELT_W / 2 - 0.1, true);
    kerb(1.7, ENTRY - 0.6, BELT_W / 2 + 0.1, false);
    kerb(ENTRY + 4.6, SLOTS - 1.7, BELT_W / 2 + 0.1, false);

    // Queue road.
    const q0 = queuePoint(-1.6, 0.9), q1 = queuePoint(70, 0.9), q2 = queuePoint(70, -0.9), q3 = queuePoint(-1.6, -0.9);
    this.flat(new THREE.Shape().moveTo(q0.x, -q0.z).lineTo(q1.x, -q1.z).lineTo(q2.x, -q2.z).lineTo(q3.x, -q3.z), G.belt, 0.045);

    // Bays.
    this.bayMarks = Array.from({ length: MAX_BAYS }, (_, i) => {
      const mark = new THREE.Group(), x = bayX(i);
      const edge = new THREE.Mesh(new THREE.ShapeGeometry(rect(-0.6, -1.32, 0.6, 1.32, 0.2)).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#c9cef0' }));
      const floor = new THREE.Mesh(new THREE.ShapeGeometry(rect(-0.54, -1.26, 0.54, 1.26, 0.16)).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#7079ad' }));
      floor.position.y = 0.005;
      floor.receiveShadow = true;
      mark.add(edge, floor);
      mark.position.set(x, 0.04, BAY_Z);
      this.scene.add(mark);
      return { mark, edge, floor };
    });

    const add = (g, x, z, mat = this.matte) => {
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, 0, z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };
    add(kioskGeometry(), 0, LOOP_Z);
    const small = treeGeometry().scale(0.62, 0.62, 0.62);
    for (const x of [-1.75, 1.75]) add(small, x, LOOP_Z);

    // Trees and houses, from a fixed list of pseudo-random numbers so the town never changes.
    let n = 7;
    const rand = () => (n = (n * 16807) % 2147483647) / 2147483647;
    const spots = [[-6.4, -6.9], [6.45, -6.8], [-6.5, -13.6], [-5.2, -13.9]];
    for (let i = 0; i < 230; i++) {
      const x = (rand() - 0.5) * 60, z = -24 + rand() * 44;
      const road = z > -7.2 && z < -0.6, town = Math.abs(x) < 8.2 && z > -15.6 && z < 12;
      const queue = Math.abs(z - (QUEUE.z + (x - QUEUE.x) * QUEUE.dz / QUEUE.dx)) < 2.2 && x > 2;
      const house = z < -7 && Math.abs(x) > 8 && (Math.round(x / 4.6) & 1) === 0;
      if (!road && !town && !queue && !house) spots.push([x, z]);
    }
    const trees = new THREE.InstancedMesh(treeGeometry(), this.matte, spots.length), m = new THREE.Matrix4();
    spots.forEach(([x, z], i) => { const k = 0.8 + rand() * 0.6; m.makeScale(k, k, k).setPosition(x, 0, z); trees.setMatrixAt(i, m); });
    trees.castShadow = true;
    this.scene.add(trees);
    const walls = ['#ffd1a6', '#ffb3a7', '#cfe6ff', '#fff0b8', '#e5d4ff'], roofs = ['#e9634f', '#3f6fd1', '#ef9b2d', '#7b57c9'];
    for (let i = -6; i <= 6; i++) {
      const x = i * 4.6;
      if (Math.abs(x) < 9 || x > 0) continue;
      add(houseGeometry(3, 1.6 + rand() * 2, 2.4, walls[(i + 12) % 5], roofs[(i + 12) % 4]), x, -9.3 - rand());
    }
    for (let i = 2; i <= 6; i++) add(houseGeometry(3, 1.6 + rand() * 1.8, 2.4, walls[i % 5], roofs[i % 4]), i * 4.6, -8.7);
  }

  geometry(size, c) {
    const key = size + ':' + c;
    if (!this.geometries.has(key)) this.geometries.set(key, busGeometry(size, COLORS[c].hex));
    return this.geometries.get(key);
  }

  load(state) {
    for (const v of this.buses.values()) this.scene.remove(v.mesh);
    this.buses.clear();
    this.walkers = [];
    this.confetti = [];
    this.smoke = [];
    this.entering.clear();
    this.bumps.clear();
    for (const b of state.buses) {
      const mesh = new THREE.Mesh(this.geometry(b.size, b.c), this.paint);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.id = b.id;
      this.scene.add(mesh);
      this.buses.set(b.id, { mesh, path: null, pop: 0 });
    }
  }

  resize(inset) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // Fit the play area in the space that the controls leave free.
    const pts = [[-5.95, -12.9], [5.95, -12.9], [-5.95, 10.1], [5.95, 10.1], [-5.95, -4], [5.95, -4]].map(([x, z]) => new THREE.Vector3(x, 0, z));
    const box = { w, h: h - inset.top - inset.bottom };
    let dist = 50, tx = 0, tz = -1.5;
    const tilt = 0.5;
    for (let i = 0; i < 40; i++) {
      this.camera.position.set(tx, Math.cos(tilt) * dist, tz + Math.sin(tilt) * dist);
      this.camera.lookAt(tx, 0, tz);
      this.camera.updateMatrixWorld();
      const s = pts.map(p => p.clone().project(this.camera)).map(p => ({ x: (p.x + 1) / 2 * w, y: (1 - p.y) / 2 * h }));
      const ys = s.map(p => p.y), xs = s.map(p => p.x);
      const top = Math.min(...ys), bottom = Math.max(...ys), left = Math.min(...xs), right = Math.max(...xs);
      const k = Math.max((right - left) / box.w, (bottom - top) / box.h);
      tz += ((top + bottom) / 2 - (inset.top + box.h / 2)) * 23 / (bottom - top);
      dist *= 1 + (k - 1) * 0.8;
    }
    this.camera.far = dist * 3;
    this.camera.updateProjectionMatrix();
  }

  toScreen(x, y, z) {
    const p = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (p.x + 1) / 2 * this.canvas.clientWidth, y: (1 - p.y) / 2 * this.canvas.clientHeight };
  }

  bayLabel(i) { return this.toScreen(bayX(i), 0, BAY_Z + 1.62); }

  // Bus under a tap. If the tap just misses, take the closest bus within a finger's width.
  pick(px, py, state) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(px / w * 2 - 1, 1 - py / h * 2), this.camera);
    const lot = state.buses.filter(b => b.st === 'lot');
    const hit = ray.intersectObjects(lot.map(b => this.buses.get(b.id).mesh))[0];
    if (hit) return hit.object.userData.id;
    let best = null, near = 22;
    for (const b of lot) {
      const s = this.toScreen(b.x, 0.4, b.z), d = Math.hypot(s.x - px, s.y - py);
      if (d < near) { near = d; best = b.id; }
    }
    return best;
  }

  pickBay(px, py) {
    for (let i = 0; i < MAX_BAYS; i++) {
      const s = this.toScreen(bayX(i), 0, BAY_Z), e = this.toScreen(bayX(i) + 0.6, 0, BAY_Z + 1.3);
      if (Math.abs(px - s.x) < e.x - s.x && Math.abs(py - s.y) < e.y - s.y) return i;
    }
    return -1;
  }

  bump(id, other, dist) {
    this.bumps.set(id, { t: 0, dist: Math.min(dist, 0.9) });
    this.bumps.set(other, { t: -0.12, dist: 0, shake: true });
  }

  handle(ev, state) {
    if (ev.type === 'board') {
      const bus = state.buses[ev.id];
      for (let j = 0; j < ROW; j++) {
        const p = beltPoint(0, lane(j));
        this.walkers.push({ x0: p.x, z0: p.z, x1: bayX(bus.bay), z1: BAY_Z - SIZES[bus.size].len / 2 + 0.25, c: ev.c, id: ev.id, t: -(ROW - 1 - j) * 0.06, bus: this.buses.get(ev.id) });
      }
    } else if (ev.type === 'enter') {
      this.entering.set(ev.slot, 0);
      this.queueShift = 1;
    } else if (ev.type === 'leave' && !this.calm.matches) this.burst(bayX(state.buses[ev.id].bay), BAY_Z - 0.6, 20);
    else if (ev.type === 'won' && !this.calm.matches) for (let i = 0; i < 6; i++) this.burst(-4 + i * 1.6, -3 + (i % 2) * 4, 32);
  }

  burst(x, z, n) {
    for (let i = 0; i < n && this.confetti.length < 240; i++) {
      const a = Math.random() * 6.28, v = 0.6 + Math.random() * 2.2;
      this.confetti.push({ x, y: 0.9, z, vx: Math.cos(a) * v, vy: 3 + Math.random() * 3.5, vz: Math.sin(a) * v, r: Math.random() * 6, c: i % 8, t: 0 });
    }
  }

  placeBus(b, v, t) {
    const m = v.mesh;
    m.visible = b.st !== 'gone';
    if (!m.visible) return;
    let x = b.x, z = b.z, a = b.a, y = 0;
    const bump = this.bumps.get(b.id);
    if (b.st === 'lot' && bump && bump.t > 0) {
      const d = dirOf(a);
      if (bump.shake) a += Math.sin(bump.t * 45) * 0.06 * Math.max(0, 1 - bump.t * 3);
      else {
        const k = Math.sin(clamp(bump.t / 0.34, 0, 1) * Math.PI) * (bump.dist + 0.05);
        x += d.x * k;
        z += d.z * k;
      }
    } else if (b.st === 'drive') {
      const k = clamp((t - b.t0) / (b.t1 - b.t0), 0, 1);
      if (b.air) {
        const e = ease(k);
        x += (bayX(b.bay) - x) * e;
        z += (BAY_Z - z) * e;
        a = Math.atan2(Math.sin(a), Math.cos(a)) * (1 - e);
        y = Math.sin(Math.PI * k) ** 0.6 * 3.2;
      } else {
        v.path ??= smooth(route(b, b.bay));
        const u = glide(k), p = v.path.getPointAt(u), d = v.path.getTangentAt(clamp(u, 0.001, 0.999));
        x = p.x;
        z = p.z;
        a = Math.atan2(d.x, -d.z);
        if (!this.calm.matches && Math.random() < 0.3) this.puff(x - d.x * 0.9, z - d.z * 0.9);
      }
    } else if (b.st === 'bay' || b.st === 'leave') {
      x = bayX(b.bay);
      z = BAY_Z;
      a = 0;
      if (b.st === 'leave') {
        const k = clamp((t - b.t0) / (b.t1 - b.t0), 0, 1), back = ease(clamp(k / 0.42, 0, 1)), go = clamp((k - 0.42) / 0.58, 0, 1);
        z += (LANE.top + 0.05 - BAY_Z) * back;
        a = Math.PI / 2 * back;
        x += go * go * 19;
        if (go > 0 && !this.calm.matches) this.puff(x - 1.1, z);
      }
    }
    m.position.set(x, y, z);
    m.rotation.y = -a;
    v.pop = Math.max(0, v.pop - 0.09);
    const s = 1 + Math.sin(v.pop * Math.PI) * 0.1;
    m.scale.set(s, 1 + (s - 1) * 1.6, s);
  }

  puff(x, z) { if (this.smoke.length < 60) this.smoke.push({ x: x + (Math.random() - 0.5) * 0.2, z: z + (Math.random() - 0.5) * 0.2, t: 0 }); }

  draw(state, dt, { selected = null, hinted = null, lifting = false } = {}) {
    this.clock += dt;
    const t = state.t, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), size = new THREE.Vector3(1, 1, 1);
    for (const [id, b] of this.bumps) { b.t += dt; if (b.t > 0.6) this.bumps.delete(id); }
    for (const b of state.buses) this.placeBus(b, this.buses.get(b.id), t);

    let n = 0;
    const put = (x, y, z, a, c, k = 1) => {
      if (n >= MAX_RIDERS) return;
      m.compose(pos.set(x, y, z), q.setFromAxisAngle(up, a), size.setScalar(k));
      this.riders.setMatrixAt(n, m);
      this.riders.setColorAt(n++, this.palette[c]);
    };
    for (const [slot, k] of this.entering) { const v = k + dt * 4; if (v >= 1) this.entering.delete(slot); else this.entering.set(slot, v); }
    this.queueShift = Math.max(0, this.queueShift - dt * 5);
    const bob = (i, j) => this.calm.matches ? 0 : Math.abs(Math.sin(this.clock * 7 + i * 1.7 + j)) * 0.05;
    for (let i = 0; i < SLOTS; i++) {
      if (state.slots[i] < 0) continue;
      const inK = this.entering.get(i);
      for (let j = 0; j < ROW; j++) {
        const p = beltPoint(i + state.belt, lane(j));
        let { x, z } = p;
        if (inK !== undefined) { const f = queuePoint(0, lane(j)), e = ease(inK); x = f.x + (x - f.x) * e; z = f.z + (z - f.z) * e; }
        put(x, 0.05 + bob(i, j), z, p.a, state.slots[i]);
      }
    }
    for (let i = 0; i < Math.min(QUEUE.show, state.queue.length); i++)
      for (let j = 0; j < ROW; j++) {
        const p = queuePoint(i + this.queueShift, lane(j));
        put(p.x, 0.05, p.z, -1, state.queue[i]);
      }
    this.walkers = this.walkers.filter(w => {
      w.t += dt;
      const k = clamp(w.t / 0.5, 0, 1);
      put(w.x0 + (w.x1 - w.x0) * k, 0.05 + Math.sin(k * Math.PI) * 0.55 + k * 0.4, w.z0 + (w.z1 - w.z0) * k, Math.atan2(w.x1 - w.x0, w.z1 - w.z0), w.c, 1 - Math.max(0, k - 0.8) * 2.5);
      if (k >= 1) w.bus.pop = 1;
      return k < 1;
    });
    this.riders.count = n;
    this.riders.instanceMatrix.needsUpdate = true;
    if (this.riders.instanceColor) this.riders.instanceColor.needsUpdate = true;

    this.confetti = this.confetti.filter(c => {
      c.t += dt; c.vy -= 9 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.r += dt * 8;
      return c.y > 0;
    });
    this.confetti.forEach((c, i) => {
      m.compose(pos.set(c.x, c.y, c.z), q.setFromAxisAngle(up.set(0.6, 0.5, 0.62), c.r), size.setScalar(1));
      this.bits.setMatrixAt(i, m);
      this.bits.setColorAt(i, this.palette[c.c]);
    });
    this.bits.count = this.confetti.length;
    this.bits.instanceMatrix.needsUpdate = true;
    if (this.bits.instanceColor) this.bits.instanceColor.needsUpdate = true;
    this.smoke = this.smoke.filter(s => (s.t += dt * 2.4) < 1);
    this.smoke.forEach((s, i) => {
      const k = Math.sin((0.25 + s.t * 0.75) * Math.PI) * 0.9;
      m.makeScale(k, k, k).setPosition(s.x, 0.15 + s.t * 0.4, s.z);
      this.puffs.setMatrixAt(i, m);
    });
    this.puffs.count = this.smoke.length;
    this.puffs.instanceMatrix.needsUpdate = true;

    const target = state.buses[selected ?? hinted];
    this.ring.visible = !!target && target.st === 'lot';
    if (this.ring.visible) {
      const s = SIZES[target.size].len / 2 + 0.28 + (this.calm.matches ? 0 : Math.sin(this.clock * 6) * 0.07);
      this.ring.position.set(target.x, 0.8, target.z);
      this.ring.scale.setScalar(s);
      this.ring.material.color.set('#1d2348');
    }
    this.bayMarks.forEach(({ floor, edge }, i) => {
      const open = i < state.bays.length;
      this.bayMarks[i].mark.visible = open || (i === state.bays.length && state.extraBay);
      floor.material.color.set(open ? (lifting && state.bays[i] < 0 ? '#9aa4e8' : '#7079ad') : '#5b6390');
      edge.material.color.set(open ? '#c9cef0' : '#7d86b8');
    });
    this.renderer.render(this.scene, this.camera);
  }
}
