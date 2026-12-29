import { TICK, SIZES, addBay, createGame, hint, inLot, isClear, ridersLeft, step, tap } from './core.js';
import { LEVELS, buildLevel } from './levels.js';
import { COLORS } from './models.js';
import { View } from './view.js';
import { setSound, sound, unlock } from './sound.js';

const $ = id => document.getElementById(id);
const KEY = 'loop-depot:v1';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
const save = Object.assign({ open: 0, level: 0, sound: true, fast: false, run: null }, read());
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private mode: play on without a save */ } };

let view, level, game, total, selected = null, hinted = null, hintUntil = 0, lifting = false, carry = 0, last = 0, toastTimer;

// ---------- screen text ----------

function toast(text, time = 2200) {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  $('toast').classList.toggle('on', !!text);
  if (time) toastTimer = setTimeout(() => $('toast').classList.remove('on'), time);
}

const labels = Array.from({ length: 6 }, (_, i) => $('bays').appendChild(Object.assign(document.createElement('output'), { id: 'bay' + i })));

function layout() {
  const top = $('top').getBoundingClientRect().bottom, bottom = innerHeight - $('tools').getBoundingClientRect().top;
  view.resize({ top: top + 4, bottom: bottom + 4 });
  labels.forEach((el, i) => { const p = view.bayLabel(i); el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; });
}

function hud() {
  const left = ridersLeft(game);
  $('left').firstChild.data = left;
  $('bar').style.width = (1 - left / total) * 100 + '%';
  labels.forEach((el, i) => {
    const id = game.bays[i], b = game.buses[id];
    const show = b && b.st === 'bay' && b.need > 0;
    const locked = i === game.bays.length && game.extraBay;
    el.hidden = !show && !locked;
    if (locked) { el.textContent = '+'; el.style.background = '#fffdf8'; el.style.color = '#1d2348'; }
    if (show) {
      el.textContent = b.need * 4;
      el.style.background = COLORS[b.c].hex;
      el.style.color = ['yellow', 'aqua', 'orange', 'green', 'pink'].includes(COLORS[b.c].name) ? '#1d2348' : '#fff';
    }
  });
  $('lift').disabled = !game.lifts;
  $('lift').setAttribute('aria-pressed', lifting);
  $('extra').disabled = !game.extraBay;
}

// ---------- game flow ----------

function start(n, saved) {
  level = buildLevel(n);
  game = saved ?? createGame(level);
  total = level.rows.length * 4;
  save.level = n;
  selected = hinted = null;
  lifting = false;
  carry = 0;
  view.load(game);
  $('name').textContent = `${n + 1}. ${level.name}`;
  for (const d of document.querySelectorAll('dialog')) d.close();
  hud();
  layout();
  persist();
  if (n === 0 && !game.moves) {
    hinted = hint(game);
    hintUntil = Infinity;
    toast('Tap a bus with a clear road. It collects riders of its own colour.', 0);
  } else toast('');
}

function persist() {
  save.run = game.status === 'play' && game.moves ? game : null;
  store();
}

function send(id) {
  if (id == null || game.status !== 'play') return;
  const lift = lifting, r = tap(game, id, { lift });
  if (r.ok) {
    lifting = false;
    selected = hinted = null;
    sound.go();
    toast('');
  } else if (r.why === 'blocked') {
    view.bump(id, r.id, r.dist);
    sound.honk();
  } else if (r.why === 'full') {
    sound.honk();
    toast('All bays are full. Wait for a bus to fill up.');
  }
  hud();
}

function openBay() {
  if (!addBay(game)) return;
  $('jam').close();
  toast('Extra bay open');
  hud();
}

function finish(type) {
  if (type === 'won') {
    save.open = Math.max(save.open, level.id + 1);
    save.level = level.id + 1;
    sound.win();
    const s = Math.round(game.t);
    $('wontext').textContent = `${total} riders left on ${game.buses.length} buses in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.`;
    setTimeout(() => { if (game.status === 'won' && !$('won').open) $('won').showModal(); }, 900);
  } else {
    sound.jam();
    $('rescue').hidden = !game.extraBay;
    $('jamtext').textContent = game.extraBay
      ? 'No parked bus matches a rider on the belt. Open the extra bay, or start again.'
      : 'No parked bus matches a rider on the belt. Look at the belt first, then send the colours that you see.';
    $('jam').showModal();
  }
  persist();
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  const paused = $('levels').open;
  if (!paused) {
    // Nothing left to decide once the lot is empty, so run the end faster.
    carry += dt * (inLot(game).length ? (save.fast ? 2 : 1) : 2.5);
    const events = [];
    while (carry >= TICK) { step(game, events); carry -= TICK; }
    for (const e of events) {
      view.handle(e, game);
      if (e.type === 'board') sound.board(SIZES[game.buses[e.id].size].rows - 1 - game.buses[e.id].need);
      if (e.type === 'leave') sound.leave();
      if (e.type === 'won' || e.type === 'jammed') finish(e.type);
    }
    if (events.length) hud();
  }
  if (now > hintUntil) hinted = null;
  view.draw(game, paused ? 0 : dt, { selected, hinted, lifting });
  requestAnimationFrame(frame);
}

// ---------- controls ----------

function showLevels() {
  const n = Math.max(LEVELS.length, save.open + 1);
  $('grid').replaceChildren(...Array.from({ length: n }, (_, i) => {
    const b = document.createElement('button'), num = document.createElement('b'), name = document.createElement('span');
    num.textContent = i + 1;
    name.textContent = LEVELS[i]?.name ?? 'Night shift ' + (i - LEVELS.length + 1);
    b.append(num, name);
    b.disabled = i > save.open;
    if (i === level.id) b.setAttribute('aria-current', 'true');
    b.onclick = () => start(i);
    return b;
  }));
  $('levels').showModal();
}

function giveHint() {
  if (!game.bays.includes(-1)) return toast('All bays are full. Wait for a bus to fill up.');
  hinted = hint(game);
  selected = null;
  hintUntil = performance.now() + 4000;
  if (hinted == null) toast('No bus left to send. The last riders are on their way.');
}

function toggleLift() {
  if (!game.lifts) return;
  lifting = !lifting;
  toast(lifting ? 'Tap any bus. The crane lifts it over the others.' : '', 0);
  hud();
}

function setFlags() {
  setSound(save.sound);
  $('sound').setAttribute('aria-pressed', save.sound);
  $('speed').setAttribute('aria-pressed', save.fast);
  store();
}

// Arrow keys move between buses that can be sent. Enter sends.
function cycle(by) {
  const lot = inLot(game), free = lot.filter(b => lifting || isClear(b, lot)).sort((a, b) => a.x - b.x || a.z - b.z);
  if (!free.length) return;
  const i = free.findIndex(b => b.id === selected);
  selected = free[i < 0 ? 0 : (i + by + free.length) % free.length].id;
  const b = game.buses[selected];
  $('say').textContent = `${COLORS[b.c].name} bus, ${SIZES[b.size].rows * 4} seats`;
}

function boot() {
  const canvas = $('stage');
  try { view = new View(canvas); } catch {
    $('fail').hidden = false;
    return;
  }
  canvas.addEventListener('pointerdown', e => {
    unlock();
    if (view.pickBay(e.clientX, e.clientY) === game.bays.length && game.extraBay) return openBay();
    const id = view.pick(e.clientX, e.clientY, game);
    selected = null;
    if (id != null) send(id);
  });
  canvas.addEventListener('pointermove', e => { canvas.style.cursor = view.pick(e.clientX, e.clientY, game) != null ? 'pointer' : ''; });
  addEventListener('pointerdown', unlock);
  addEventListener('keydown', e => {
    unlock();
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
    const onButton = e.target.closest?.('button');
    const act = { ArrowRight: () => cycle(1), ArrowDown: () => cycle(1), ArrowLeft: () => cycle(-1), ArrowUp: () => cycle(-1), Enter: () => send(selected), h: giveHint, l: toggleLift, b: openBay, r: () => start(level.id), Escape: () => lifting && toggleLift() }[e.key];
    if (!act || (onButton && e.key === 'Enter')) return;
    e.preventDefault();
    act();
  });
  $('menu').onclick = showLevels;
  $('restart').onclick = () => start(level.id);
  $('sound').onclick = () => { save.sound = !save.sound; setFlags(); };
  $('speed').onclick = () => { save.fast = !save.fast; setFlags(); };
  $('hint').onclick = giveHint;
  $('lift').onclick = toggleLift;
  $('extra').onclick = openBay;
  $('rescue').onclick = openBay;
  $('retry').onclick = $('again').onclick = () => start(level.id);
  $('next').onclick = () => start(level.id + 1);
  $('closelevels').onclick = () => $('levels').close();
  // These two need an answer, so Escape must not close them.
  for (const id of ['won', 'jam']) $(id).addEventListener('cancel', e => e.preventDefault());
  addEventListener('resize', layout);
  document.fonts?.ready.then(layout);
  addEventListener('pagehide', persist);
  document.addEventListener('visibilitychange', () => document.hidden && persist());
  setInterval(persist, 5000);
  setFlags();
  const run = save.run;
  start(save.level, run?.level === save.level && run.slots?.length ? run : null);
  requestAnimationFrame(frame);
}

// For end-to-end tests and the browser console.
window.loopDepot = { get game() { return game; }, get view() { return view; }, start, hint: () => hint(game) };
boot();
