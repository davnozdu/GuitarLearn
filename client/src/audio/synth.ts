import { fretToMidi, midiToFrequency } from './musicTheory';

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
 * Plucked acoustic-like guitar tone using Karplus-Strong synthesis
 */
export function playGuitarNote(
  frequency: number,
  volume = 0.6,
  durationSec = 1.6
): void {
  const ctx = getSynthContext();
  const sampleRate = ctx.sampleRate;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, totalSamples, sampleRate);
  const data = buffer.getChannelData(0);

  const period = Math.max(2, Math.round(sampleRate / frequency));
  const ring = new Float32Array(period);

  // Warm initial pluck excitation (filtered noise)
  let prev = 0;
  for (let i = 0; i < period; i++) {
    const noise = Math.random() * 2 - 1;
    ring[i] = 0.6 * noise + 0.4 * prev;
    prev = ring[i];
  }

  // Karplus-Strong low-pass feedback loop
  const decay = frequency < 130 ? 0.9965 : frequency < 260 ? 0.995 : 0.9935;
  let idx = 0;
  for (let i = 0; i < totalSamples; i++) {
    const current = ring[idx];
    const next = ring[(idx + 1) % period];
    const avg = 0.5 * (current + next) * decay;
    data[i] = current;
    ring[idx] = avg;
    idx = (idx + 1) % period;
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.05, Math.min(1, volume)) * 0.45, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationSec);

  source.connect(gain);
  gain.connect(ctx.destination);
  source.start();
}

export function playFretNote(stringNumber: number, fret: number, volume = 0.6): void {
  const freq = midiToFrequency(fretToMidi(stringNumber, fret));
  playGuitarNote(freq, volume);
}

/**
 * Crisp woodblock-style metronome click
 */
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

/**
 * Gentle positive chime when a note is cleanly hit
 */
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
