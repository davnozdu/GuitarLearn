import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PitchDetector } from 'pitchy';
import { getStringsForOffset } from './musicTheory';
import { karplusStrong } from './karplus';
import { TunerTracker, type TunerInput, type TunerReading } from './tunerStabilizer';

const FRAME_MS = 16;
const strings = getStringsForOffset(0);
const byNum = (n: number) => strings.find((s) => s.stringNumber === n)!;
const detune = (freq: number, cents: number) => freq * 2 ** (cents / 1200);

/** Детерминированный генератор, чтобы тесты не «мигали». */
function rng(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

class Sim {
  t = 1000;
  onsetId = 0;
  readings: TunerReading[] = [];
  constructor(readonly tracker: TunerTracker) {}
  run(ms: number, freqAt: (i: number) => number | null, opts: { onset?: boolean } = {}) {
    if (opts.onset) this.onsetId += 1;
    const out: TunerReading[] = [];
    for (let i = 0; i < ms / FRAME_MS; i++) {
      this.t += FRAME_MS;
      const frequency = freqAt(i);
      const input: TunerInput = {
        frequency,
        clarity: frequency ? 0.95 : 0,
        onsetId: this.onsetId,
        timestamp: this.t,
      };
      out.push(this.tracker.push(input));
    }
    this.readings.push(...out);
    return out;
  }
}

function changes<T>(items: T[]): number {
  let n = 0;
  for (let i = 1; i < items.length; i++) if (items[i] !== items[i - 1]) n += 1;
  return n;
}

test('дрожащий сигнал даёт спокойную стрелку и одно указание', () => {
  const sim = new Sim(new TunerTracker(strings));
  const r = rng();
  const out = sim.run(3000, () => detune(110, -25 + (r() - 0.5) * 24), { onset: true });
  const settled = out.slice(40);
  assert.ok(settled.every((x) => x.string?.stringNumber === 5));
  assert.ok(settled.every((x) => x.advice === 'tighten'));
  const cents = settled.map((x) => x.cents!);
  assert.ok(Math.max(...cents) - Math.min(...cents) < 8, 'стрелка не должна прыгать');
  // Цифра на экране меняется не чаще ~4 раз в секунду
  assert.ok(changes(settled.map((x) => x.displayCents)) <= 11);
});

test('обертоны затухающей струны не перекидывают на другую струну', () => {
  const sim = new Sim(new TunerTracker(strings));
  sim.run(600, () => detune(82.41, -15), { onset: true });
  const out = sim.run(1500, (i) => detune(82.41, -15) * (i % 3 === 0 ? 3 : i % 7 === 0 ? 2 : 1));
  assert.ok(out.every((x) => x.string?.stringNumber === 6));
  assert.ok(out.every((x) => x.advice === 'tighten'));
  const only3 = sim.run(700, () => detune(82.41, -15) * 3);
  assert.ok(only3.every((x) => x.string?.stringNumber === 6));
});

test('новая струна распознаётся после нового удара', () => {
  const sim = new Sim(new TunerTracker(strings));
  sim.run(800, () => 82.41, { onset: true });
  const out = sim.run(900, () => detune(329.63, 20), { onset: true });
  assert.equal(out.at(-1)!.string?.stringNumber, 1);
  assert.equal(out.at(-1)!.advice, 'loosen');
});

test('на границе «в строе» указание не мигает', () => {
  const sim = new Sim(new TunerTracker(strings));
  const r = rng(3);
  sim.run(600, () => 196, { onset: true });
  const out = sim.run(3000, () => detune(196, 6 + (r() - 0.5) * 6));
  assert.ok(changes(out.map((x) => x.advice)) <= 1);
});

test('после затухания показание держится, а затем убирается', () => {
  const sim = new Sim(new TunerTracker(strings));
  sim.run(800, () => detune(146.83, 30), { onset: true });
  const quiet = sim.run(1000, () => null);
  assert.ok(quiet.every((x) => x.advice === 'loosen'));
  assert.equal(quiet.at(-1)!.live, false);
  const later = sim.run(2500, () => null);
  assert.equal(later.at(-1)!.string, null);
  assert.equal(later.at(-1)!.advice, 'none');
});

test('подтверждение требует устойчивого попадания и переживает один плохой кадр', () => {
  const sim = new Sim(new TunerTracker(strings, 5));
  assert.equal(sim.run(250, () => 110, { onset: true }).at(-1)!.confirmed, false);
  const out = sim.run(1300, (i) => (i === 20 ? null : i === 30 ? 220 : 110));
  assert.equal(out.at(-1)!.confirmed, true);
});

test('в мастере чужая струна не засчитывается', () => {
  for (const other of [2, 1]) {
    // B3 и E4 — почти точные 3-я и 4-я гармоники E2
    const sim = new Sim(new TunerTracker(strings, 6));
    const out = sim.run(2000, () => byNum(other).frequency, { onset: true });
    assert.ok(out.every((x) => !x.confirmed && x.advice !== 'ok'));
    assert.equal(out.at(-1)!.otherString?.stringNumber, other);
  }
});

test('подтягивание струны: показание следует за ней', () => {
  const sim = new Sim(new TunerTracker(strings, 4));
  const n = 3000 / FRAME_MS;
  sim.run(3000, (i) => detune(146.83, -90 + (90 * i) / n), { onset: true });
  const out = sim.run(1500, () => 146.83);
  assert.ok(Math.abs(out.at(-1)!.cents!) < 1);
  assert.equal(out.at(-1)!.advice, 'ok');
});

test('эталонный звук каждой струны сам настроен (±3 цента) во всех тембрах', () => {
  const sampleRate = 48000;
  const det = PitchDetector.forFloat32Array(4096);
  for (const timbre of ['nylon', 'steel', 'electric', 'guitalele'] as const) {
    for (const s of strings) {
      const { data, playbackRate } = karplusStrong(s.frequency, sampleRate, 0.5, timbre);
      const buf = data.slice(4096, 8192);
      const [f] = det.findPitch(buf, sampleRate);
      const cents = 1200 * Math.log2((f * playbackRate) / s.frequency);
      assert.ok(Math.abs(cents) < 3, `${timbre} ${s.name}: ${cents.toFixed(1)}c`);
    }
  }
});

test('настоящий детектор + трекер на синтезированной струне: ровно и верно', () => {
  const sampleRate = 48000;
  const det = PitchDetector.forFloat32Array(4096);
  const r = rng(11);
  for (const s of strings) {
    const f0 = detune(s.frequency, -18);
    const total = sampleRate * 3;
    const sig = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      const t = i / sampleRate;
      let v = (r() - 0.5) * 0.01;
      // Слабая основная гармоника, как у микрофона телефона; верхние гаснут медленнее
      for (const [h, a, d] of [[1, 0.15, 1.6], [2, 0.5, 1.2], [3, 0.4, 0.7], [4, 0.2, 1.5]]) {
        v += a * Math.exp(-t * d) * Math.sin(2 * Math.PI * f0 * h * t);
      }
      sig[i] = v * 0.4;
    }
    const tracker = new TunerTracker(strings);
    const out: TunerReading[] = [];
    for (let i = 4096; i < total; i += 800) {
      const [f, clarity] = det.findPitch(sig.subarray(i - 4096, i), sampleRate);
      out.push(
        tracker.push({ frequency: clarity > 0.62 ? f : null, clarity, onsetId: 1, timestamp: (i / sampleRate) * 1000 })
      );
    }
    const settled = out.slice(30);
    assert.ok(settled.every((x) => x.string?.stringNumber === s.stringNumber), s.name);
    assert.ok(settled.every((x) => x.advice === 'tighten' && Math.abs(x.cents! + 18) < 4), s.name);
  }
});
