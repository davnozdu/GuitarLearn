import { fretToMidi, midiToFrequency } from './musicTheory';
import type { SynthTimbre } from './instrumentPresets';

let sharedSynthCtx: AudioContext | null = null;

function getSynthContext(): AudioContext {
  if (!sharedSynthCtx || sharedSynthCtx.state === 'closed') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedSynthCtx = new AudioCtx();
  }
  if (sharedSynthCtx.state === 'suspended') {
    sharedSynthCtx.resume().catch(() => {});
  }
  return sharedSynthCtx;
}

/**
 * Plucked guitar tone using Karplus-Strong synthesis with selectable timbre:
 * - 'nylon'     : warm, mellow classical guitar pluck
 * - 'guitalele' : light, bright short-scale nylon mini-guitar pluck
 * - 'steel'     : bright acoustic guitar pluck
 * - 'electric'  : crisp, longer-sustain clean electric tone
 */
export function playGuitarNote(
  frequency: number,
  volume = 0.6,
  durationSec = 1.6,
  timbre: SynthTimbre = 'steel'
): void {
  const ctx = getSynthContext();
  const sampleRate = ctx.sampleRate;
  const effectiveDuration =
    timbre === 'electric'
      ? durationSec * 1.15
      : timbre === 'guitalele'
        ? durationSec * 0.78
        : durationSec;
  const totalSamples = Math.floor(sampleRate * effectiveDuration);
  const buffer = ctx.createBuffer(1, totalSamples, sampleRate);
  const data = buffer.getChannelData(0);

  const period = Math.max(2, Math.round(sampleRate / frequency));
  const ring = new Float32Array(period);

  const smoothFactor =
    timbre === 'nylon'
      ? 0.72
      : timbre === 'guitalele'
        ? 0.56
        : timbre === 'electric'
          ? 0.25
          : 0.42;
  let prev = 0;
  for (let i = 0; i < period; i++) {
    const noise = Math.random() * 2 - 1;
    ring[i] = (1 - smoothFactor) * noise + smoothFactor * prev;
    prev = ring[i];
  }

  const baseDecay =
    timbre === 'guitalele'
      ? 0.988
      : timbre === 'nylon'
        ? 0.992
        : timbre === 'electric'
          ? 0.9972
          : 0.995;
  const decay = frequency < 140 ? Math.min(0.998, baseDecay + 0.0015) : baseDecay;

  let idx = 0;
  for (let i = 0; i < totalSamples; i++) {
    const current = ring[idx];
    const next = ring[(idx + 1) % period];
    const avg =
      timbre === 'nylon'
        ? (0.35 * current + 0.65 * next) * decay
        : 0.5 * (current + next) * decay;
    data[i] = current;
    ring[idx] = avg;
    idx = (idx + 1) % period;
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value =
    timbre === 'nylon'
      ? 1900
      : timbre === 'guitalele'
        ? 2800
        : timbre === 'electric'
          ? 3800
          : 3100;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(
    Math.max(0.05, Math.min(1, volume)) * 0.45,
    ctx.currentTime
  );
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + effectiveDuration);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start();
}

export function playFretNote(
  stringNumber: number,
  fret: number,
  volume = 0.6,
  timbre: SynthTimbre = 'steel',
  semitoneOffset = 0
): void {
  const freq = midiToFrequency(fretToMidi(stringNumber, fret, semitoneOffset));
  playGuitarNote(freq, volume, 1.5, timbre);
}

export function playMetronomeClick(accent = false, volume = 0.5): void {
  const ctx = getSynthContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(accent ? 1320 : 880, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(accent ? 660 : 440, ctx.currentTime + 0.035);

  const level = Math.max(0.05, Math.min(1, volume)) * (accent ? 0.45 : 0.28);
  gain.gain.setValueAtTime(level, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0008, ctx.currentTime + 0.05);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.055);
}

export function playSuccessPing(volume = 0.25): void {
  const ctx = getSynthContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(880, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.08);
  gain.gain.setValueAtTime(volume * 0.2, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.12);
}
