import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MissDetector, NoteGate, beatOffsetMs, hearsNote } from './noteGate';
import { karplusStrong } from './karplus';
import { midiToFrequency } from './musicTheory';
import { OnsetDetector, SPECTRAL_WINDOW, StringOnsetDetector } from './onsetDetector';

function countOnsets(levels: number[], stepMs = 33, gate = 0.01) {
  const d = new OnsetDetector();
  return levels.filter((l, i) => d.push(l, 1000 + i * stepMs, gate)).length;
}

test('один щипок даёт один удар, затухание — ни одного', () => {
  const pluck = [0.001, 0.001, ...Array.from({ length: 60 }, (_, i) => 0.2 * Math.exp(-i / 25))];
  assert.equal(countOnsets(pluck), 1);
});

test('повторный щипок звенящей струны считается новым ударом', () => {
  const decay = (a: number) => Array.from({ length: 15 }, (_, i) => a * Math.exp(-i / 12));
  assert.equal(countOnsets([0.001, 0.001, ...decay(0.2), ...decay(0.2), ...decay(0.2)]), 3);
});

test('тихий шум ниже порога не считается ударом', () => {
  assert.equal(countOnsets(Array.from({ length: 80 }, (_, i) => (i % 5 === 0 ? 0.008 : 0.002))), 0);
});

test('NoteGate: звон прошлой ноты пропускается, новый щипок и легато — нет', () => {
  const g = new NoteGate();
  g.hit(64, 5);
  assert.equal(g.isRinging({ active: true, midi: 64, onsetId: 5, timestamp: 0 }), true);
  assert.equal(g.isRinging({ active: true, midi: 76, onsetId: 5, timestamp: 0 }), true);
  assert.equal(g.isRinging({ active: true, midi: null, onsetId: 5, timestamp: 0 }), true);
  assert.equal(g.isRinging({ active: true, midi: 64, onsetId: 6, timestamp: 0 }), false);
  g.hit(64, 6);
  assert.equal(g.isRinging({ active: true, midi: 65, onsetId: 6, timestamp: 0 }), false);
  g.hit(64, 6);
  assert.equal(g.isRinging({ active: false, midi: null, onsetId: 6, timestamp: 0 }), false);
});

test('NoteGate: октава без распознанного щипка не блокирует урок навсегда', () => {
  const g = new NoteGate();
  g.hit(40, 1);
  assert.equal(g.isRinging({ active: true, midi: 52, onsetId: 1, timestamp: 0 }), true);
  assert.equal(g.isRinging({ active: true, midi: 52, onsetId: 1, timestamp: 400 }), false);
});

test('MissDetector: шум атаки не ошибка, устойчивая чужая нота — одна ошибка за 700 мс', () => {
  const m = new MissDetector();
  assert.equal(m.push(true, 0), false);
  assert.equal(m.push(true, 60), false);
  assert.equal(m.push(false, 90), false);
  let misses = 0;
  for (let t = 200; t <= 1000; t += 33) if (m.push(true, t)) misses += 1;
  assert.equal(misses, 1);
});

test('NoteGate: звон прежних струн после попадания — эхо, а не ошибка', () => {
  const g = new NoteGate();
  g.hit(59, 7);
  assert.equal(g.isEcho({ onsetId: 7 }), true);
  assert.equal(g.isEcho({ onsetId: 8 }), false);
  g.reset();
  assert.equal(g.isEcho({ onsetId: 7 }), false);
});

test('NoteGate: легато разрешено, а возврат к недавно звеневшей струне — нет', () => {
  const g = new NoteGate();
  g.hit(59, 1, 1000);
  g.hit(64, 2, 2000);
  assert.equal(g.allowsLegato(59, 2500), false);
  assert.equal(g.allowsLegato(65, 2500), true);
});

test('StringOnsetDetector: щипок слышен, пока звенят другие струны', () => {
  const SR = 48000;
  let seed = 11;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const notes = [40, 45, 50, 55, 59, 64, 59, 55, 50, 45, 40];
  const gap = 0.3;
  let missed = 0;
  let extra = 0;
  for (let take = 0; take < 4; take++) {
    const x = Float32Array.from({ length: SR * 5 }, () => (random() - 0.5) * 0.002);
    notes.forEach((m, i) => {
      const { data, playbackRate } = karplusStrong(midiToFrequency(m), SR, 3, 'steel', random);
      const start = Math.round((0.4 + i * gap) * SR);
      for (let k = start; k < x.length; k++) x[k] += 0.3 * (data[Math.floor((k - start) * playbackRate)] ?? 0);
    });
    const d = new StringOnsetDetector();
    const at: number[] = [];
    for (let e = SPECTRAL_WINDOW; e < x.length; e += 1400) {
      const tail = x.subarray(e - 1024, e);
      const level = Math.sqrt(tail.reduce((a, v) => a + v * v, 0) / tail.length);
      if (d.push(x.slice(e - SPECTRAL_WINDOW, e), level, (e / SR) * 1000, 0.003)) at.push(e / SR);
    }
    const heard = notes.filter((_, i) => at.some((t) => t >= 0.395 + i * gap && t < 0.54 + i * gap));
    missed += notes.length - heard.length;
    extra += at.length - heard.length;
  }
  assert.ok(missed <= 4, `пропущено ${missed} из 44`);
  assert.ok(extra <= 4, `ложных ${extra}`);
});

test('hearsNote: щипок поверх звенящих струн засчитывается, соседняя нота — нет', () => {
  const muddy = { frequency: null, clarity: 0.4 };
  assert.equal(hearsNote({ ...muddy, struckMidi: 57 }, 57, 38, 0.78), true);
  assert.equal(hearsNote({ ...muddy, struckMidi: 58 }, 57, 38, 0.78), false);
  assert.equal(hearsNote({ ...muddy, struckMidi: null }, 57, 38, 0.78), false);
  const clean = { frequency: midiToFrequency(57), struckMidi: null };
  assert.equal(hearsNote({ ...clean, clarity: 0.95 }, 57, 38, 0.78), true);
  assert.equal(hearsNote({ ...clean, clarity: 0.5 }, 57, 38, 0.78), false);
});

test('beatOffsetMs: задержка распознавания не считается опозданием ученика', () => {
  assert.equal(beatOffsetMs(1010, 1200, 1000, 800), 10);
  assert.equal(beatOffsetMs(970, 1170, 1000, 800), -30);
  assert.equal(beatOffsetMs(1700, 1890, 1000, 800), -100);
  // Быстрый темп: пока ноту узнавали, прошла следующая доля
  assert.equal(beatOffsetMs(1020, 1220, 1300, 300), 20);
  // Легато: щипок был давно, берём момент, когда услышали ноту
  assert.equal(beatOffsetMs(200, 1020, 1000, 800), 20);
});
