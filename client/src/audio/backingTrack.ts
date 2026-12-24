import type { NoteStep } from '../../../shared/types';
import { fretToMidi, midiToFrequency } from './musicTheory';

export interface BackingProgression {
  name: string;
  /** 4 chords (1 per bar): bass MIDI + 3-note warm pad/electric-piano chord MIDIs */
  bars: { bass: number; chord: number[] }[];
}

const PROGRESSIONS: Record<'minor_am' | 'minor_em' | 'major_c' | 'major_g', BackingProgression> = {
  minor_am: {
    name: 'Am – F – C – G',
    bars: [
      { bass: 45, chord: [57, 60, 64] }, // Am
      { bass: 41, chord: [53, 57, 60] }, // F
      { bass: 48, chord: [60, 64, 67] }, // C
      { bass: 43, chord: [55, 59, 62] }, // G
    ],
  },
  minor_em: {
    name: 'Em – C – G – D',
    bars: [
      { bass: 40, chord: [52, 55, 59] }, // Em
      { bass: 48, chord: [60, 64, 67] }, // C
      { bass: 43, chord: [55, 59, 62] }, // G
      { bass: 50, chord: [54, 57, 62] }, // D
    ],
  },
  major_c: {
    name: 'C – G – Am – F',
    bars: [
      { bass: 48, chord: [60, 64, 67] }, // C
      { bass: 43, chord: [55, 59, 62] }, // G
      { bass: 45, chord: [57, 60, 64] }, // Am
      { bass: 41, chord: [53, 57, 60] }, // F
    ],
  },
  major_g: {
    name: 'G – D – Em – C',
    bars: [
      { bass: 43, chord: [55, 59, 62] }, // G
      { bass: 50, chord: [54, 57, 62] }, // D
      { bass: 40, chord: [52, 55, 59] }, // Em
      { bass: 48, chord: [60, 64, 67] }, // C
    ],
  },
};

/**
 * Picks a musical 4-bar backing progression matching the lesson's pitch classes!
 */
export function detectBackingProgressionForLesson(
  steps: NoteStep[],
  semitoneOffset = 0
): BackingProgression {
  if (steps.length === 0) return PROGRESSIONS.minor_am;
  const counts = new Array<number>(12).fill(0);
  for (const st of steps) {
    const midi = fretToMidi(st.string, st.fret, semitoneOffset);
    counts[((midi % 12) + 12) % 12] += 1;
  }
  const hasFSharp = counts[6] > counts[5];
  const eWeight = counts[4];
  const aWeight = counts[9];
  const cWeight = counts[0];
  const gWeight = counts[7];

  let chosen: BackingProgression;
  if (hasFSharp) {
    chosen = gWeight >= eWeight ? PROGRESSIONS.major_g : PROGRESSIONS.minor_em;
  } else {
    chosen = aWeight >= cWeight ? PROGRESSIONS.minor_am : PROGRESSIONS.major_c;
  }

  if (semitoneOffset === 0) return chosen;
  return {
    name: chosen.name,
    bars: chosen.bars.map((b) => ({
      bass: b.bass + semitoneOffset,
      chord: b.chord.map((n) => n + semitoneOffset),
    })),
  };
}

let sharedBackingCtx: AudioContext | null = null;
function getBackingCtx(): AudioContext {
  if (!sharedBackingCtx || sharedBackingCtx.state === 'closed') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedBackingCtx = new AudioCtx();
  }
  if (sharedBackingCtx.state === 'suspended') {
    void sharedBackingCtx.resume();
  }
  return sharedBackingCtx;
}

/**
 * Triggers a warm low-volume bass + electric-piano pad chord on a given beat (1..4)
 * so even a 1-string beginner melody sounds like playing in a real band!
 */
export function triggerBackingBandBeat(
  beat1to4: number,
  barIndex: number,
  progression: BackingProgression,
  volume = 0.35
): void {
  const ctx = getBackingCtx();
  const now = ctx.currentTime;
  const bar = progression.bars[barIndex % progression.bars.length];
  const master = Math.max(0.05, Math.min(0.6, volume * 0.42));

  // Warm bass pulse on beats 1 and 3
  if (beat1to4 === 1 || beat1to4 === 3) {
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const bassMidi = beat1to4 === 1 ? bar.bass : bar.bass + 7; // root on 1, fifth on 3
    osc.frequency.setValueAtTime(midiToFrequency(bassMidi), now);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, now);

    const dur = beat1to4 === 1 ? 0.55 : 0.35;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(master * (beat1to4 === 1 ? 0.85 : 0.52), now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  // Soft warm Rhodes/pad chord swell on beat 1 (and gentle stab on beat 3)
  if (beat1to4 === 1 || beat1to4 === 3) {
    const dur = beat1to4 === 1 ? 0.85 : 0.4;
    const chordVol = master * (beat1to4 === 1 ? 0.24 : 0.13);
    for (const midi of bar.chord) {
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(midiToFrequency(midi), now);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1400, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(chordVol, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.03);
    }
  }
}
