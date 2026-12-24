import assert from 'node:assert/strict';
import { test } from 'node:test';
import { karplusStrong } from './karplus';
import { midiToFrequency } from './musicTheory';
import { STRUCK_WINDOW, identifyStruckNote } from './struckNote';

const SR = 48000;
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/** Ноты [midi, секунда щипка] сводятся в одну запись с шумом микрофона */
function mix(notes: [number, number][], durationSec: number, seed = 7): Float32Array {
  const r = rng(seed);
  const out = Float32Array.from({ length: Math.round(SR * durationSec) }, () => (r() - 0.5) * 0.002);
  for (const [midi, at] of notes) {
    const { data, playbackRate } = karplusStrong(midiToFrequency(midi), SR, 3, 'steel', r);
    const start = Math.round(at * SR);
    for (let i = start; i < out.length; i++) {
      const p = (i - start) * playbackRate;
      const k = Math.floor(p);
      if (k + 1 >= data.length) break;
      out[i] += 0.3 * (data[k] + (data[k + 1] - data[k]) * (p - k));
    }
  }
  return out;
}

function struckAfter(previous: number[], next: number, seed: number) {
  const gap = 0.5;
  const at = previous.length * gap;
  const rec = mix([...previous.map((m, i): [number, number] => [m, i * gap]), [next, at]], at + 0.3, seed);
  const end = Math.round((at + 0.2) * SR);
  const pre = Math.round((at - 0.01) * SR);
  return identifyStruckNote(rec.slice(pre - STRUCK_WINDOW, pre), rec.slice(end - STRUCK_WINDOW, end), SR);
}

test('новая нота узнаётся, пока звенят остальные струны', () => {
  const wrong: string[] = [];
  const cases: number[][] = [
    [40, 45, 50, 55, 59, 64, 59, 55, 50, 45, 40],
    [45, 57, 60, 64, 60, 57, 45, 57, 60, 64],
    [48, 55, 60, 64, 60, 55, 43, 55, 59, 67],
    [40, 52, 55, 59, 64, 59, 55, 52],
  ];
  let total = 0;
  for (let seed = 1; seed <= 3; seed++) {
    for (const seq of cases) {
      for (let i = 1; i < seq.length; i++) {
        const prev = seq.slice(Math.max(0, i - 3), i);
        const got = struckAfter(prev, seq[i], seed);
        total += 1;
        if (got !== seq[i]) wrong.push(`${prev}+${seq[i]} -> ${got}`);
      }
    }
  }
  assert.ok(wrong.length / total <= 0.03, `${wrong.length}/${total}: ${wrong.join('; ')}`);
});

test('соседний лад не выдаётся за нужную ноту', () => {
  for (const m of [41, 46, 51, 56, 60, 65]) {
    for (const d of [-1, 1]) {
      const got = struckAfter([45, 52], m + d, 5);
      // Ошибка на октаву безопасна (ноту просто не засчитают), соседний полутон — нет
      assert.equal((got ?? -1) % 12, (m + d) % 12, `${m + d} -> ${got}`);
    }
  }
});
