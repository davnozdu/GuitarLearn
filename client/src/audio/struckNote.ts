import { midiToFrequency } from './musicTheory';

/** ~170 мс при 48 кГц: хватает, чтобы различить соседние полутона даже на 6-й струне */
export const STRUCK_WINDOW = 8192;
const MAX_HARMONIC_HZ = 4000;
const CHECKED_HARMONICS = 5;

const hannCache = new Map<number, Float64Array>();

/** Амплитудный спектр (БПФ по основанию 2, окно Ханна); длина входа — степень двойки */
export function magnitudeSpectrum(input: Float32Array): Float64Array {
  const n = input.length;
  let hann = hannCache.get(n);
  if (!hann) {
    hann = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    hannCache.set(n, hann);
  }
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    re[r] = input[i] * hann[i];
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos((2 * Math.PI * k) / size);
      const wi = -Math.sin((2 * Math.PI * k) / size);
      for (let i = k; i < n; i += size) {
        const j = i + half;
        const tr = re[j] * wr - im[j] * wi;
        const ti = re[j] * wi + im[j] * wr;
        re[j] = re[i] - tr;
        im[j] = im[i] - ti;
        re[i] += tr;
        im[i] += ti;
      }
    }
  }
  const mag = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) mag[i] = (4 * Math.hypot(re[i], im[i])) / n;
  return mag;
}

/**
 * Какую ноту только что сыграли, если другие струны ещё звенят.
 * Детектор высоты в этот момент слышит смесь, а здесь сравнивается спектр до и после щипка:
 * старые ноты только затухают, поэтому прирост даёт одна новая.
 */
export function identifyStruckNote(
  before: Float32Array,
  after: Float32Array,
  sampleRate: number,
  minMidi = 36,
  maxMidi = 88
): number | null {
  const pre = magnitudeSpectrum(before);
  const gain = magnitudeSpectrum(after);
  const binHz = sampleRate / after.length;
  const lastBin = Math.min(gain.length - 3, Math.ceil(MAX_HARMONIC_HZ / binHz));
  const firstBin = Math.floor(60 / binHz);

  let peak = 0;
  for (let i = 0; i < gain.length; i++) {
    // Старый обертон может чуть «плавать» между соседними полосами
    const old = Math.max(pre[i - 1] ?? 0, pre[i], pre[i + 1] ?? 0);
    gain[i] = Math.max(0, gain[i] - old * 1.05);
    if (i >= firstBin && i <= lastBin) peak = Math.max(peak, gain[i]);
  }
  if (peak < 0.0008) return null;

  let total = 0;
  for (let i = firstBin; i <= lastBin; i++) {
    gain[i] = gain[i] < peak * 0.02 ? 0 : gain[i];
    total += gain[i];
  }

  let best: number | null = null;
  let bestScore = 0;
  for (let midi = minMidi; midi <= maxMidi; midi++) {
    const f = midiToFrequency(midi);
    let explained = 0;
    let present = 0;
    let usedUpTo = 0;
    for (let h = 1; h * f <= MAX_HARMONIC_HZ; h++) {
      const center = Math.round((h * f) / binHz);
      let local = 0;
      for (let i = Math.max(center - 2, usedUpTo); i <= Math.min(center + 2, lastBin); i++) {
        explained += gain[i];
        // Соседний полутон задевает полосу только краем, поэтому ближе к центру вес больше
        local = Math.max(local, gain[i] * (Math.abs(i - (h * f) / binHz) <= 1.1 ? 1 : 0.3));
      }
      usedUpTo = center + 3;
      if (h <= CHECKED_HARMONICS) present += Math.min(1, Math.sqrt(local / peak) / 0.35);
    }
    const score = (explained / total) * (present / CHECKED_HARMONICS);
    if (score > bestScore) {
      bestScore = score;
      best = midi;
    }
  }
  return best;
}
