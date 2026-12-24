import type { SynthTimbre } from './instrumentPresets';

/**
 * Karplus–Strong: y[n+P] = a·y[n] + b·y[n+1] (a + b = decay).
 * Такой фильтр сокращает реальный период до P − b, а P к тому же целое, поэтому
 * без поправки эталонная нота фальшивит (до десятка центов на 1-й струне).
 * Поправка возвращается как playbackRate для AudioBufferSourceNode.
 */
export function karplusStrong(
  frequency: number,
  sampleRate: number,
  durationSec: number,
  timbre: SynthTimbre,
  random: () => number = Math.random
): { data: Float32Array<ArrayBuffer>; playbackRate: number } {
  const nextWeight = timbre === 'nylon' ? 0.65 : 0.5;
  const period = Math.max(2, Math.round(sampleRate / frequency + nextWeight));
  const playbackRate = (frequency * (period - nextWeight)) / sampleRate;

  const total = Math.max(1, Math.floor(sampleRate * durationSec));
  const data = new Float32Array(new ArrayBuffer(total * 4));
  const ring = new Float32Array(period);

  const smoothFactor =
    timbre === 'nylon' ? 0.72 : timbre === 'guitalele' ? 0.56 : timbre === 'electric' ? 0.25 : 0.42;
  let prev = 0;
  for (let i = 0; i < period; i++) {
    ring[i] = (1 - smoothFactor) * (random() * 2 - 1) + smoothFactor * prev;
    prev = ring[i];
  }
  // Постоянная составляющая почти не затухает и слышна как глухой толчок вместо ноты
  const mean = ring.reduce((a, b) => a + b, 0) / period;
  for (let i = 0; i < period; i++) ring[i] -= mean;

  const baseDecay =
    timbre === 'guitalele' ? 0.988 : timbre === 'nylon' ? 0.992 : timbre === 'electric' ? 0.9972 : 0.995;
  const decay = frequency < 140 ? Math.min(0.998, baseDecay + 0.0015) : baseDecay;

  let idx = 0;
  for (let i = 0; i < total; i++) {
    const current = ring[idx];
    const next = ring[(idx + 1) % period];
    data[i] = current;
    ring[idx] = ((1 - nextWeight) * current + nextWeight * next) * decay;
    idx = (idx + 1) % period;
  }
  return { data, playbackRate };
}
