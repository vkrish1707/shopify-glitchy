// Small synth, so the game ships no audio files. Browsers allow sound only after a tap.
let ctx = null, on = true;

export function setSound(v) { on = v; }
export function unlock() {
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch { ctx = null; }
}

function note(freq, at, len, { type = 'sine', gain = 0.12, to = freq } = {}) {
  if (!on || !ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}

const SCALE = [523, 587, 659, 784, 880, 1047];
export const sound = {
  go: () => note(150, 0, 0.3, { type: 'triangle', to: 330, gain: 0.16 }),
  honk: () => { for (const f of [392, 494]) { note(f, 0, 0.1, { type: 'square', gain: 0.035 }); note(f, 0.14, 0.13, { type: 'square', gain: 0.035 }); } },
  board: step => { for (let i = 0; i < 4; i++) note(SCALE[Math.min(step, 5)] * (1 + i * 0.02), i * 0.06, 0.09, { gain: 0.05 }); },
  leave: () => [523, 659, 784].forEach((f, i) => note(f, i * 0.07, 0.2, { type: 'triangle', gain: 0.1 })),
  win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => note(f, i * 0.12, 0.32, { type: 'triangle', gain: 0.13 })),
  jam: () => [330, 294, 220].forEach((f, i) => note(f, i * 0.18, 0.3, { type: 'triangle', gain: 0.13 })),
};
