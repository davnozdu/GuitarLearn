export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export const NOTE_NAMES_RU: Record<string, string> = {
  C: 'До',
  'C#': 'До♯',
  D: 'Ре',
  'D#': 'Ре♯',
  E: 'Ми',
  F: 'Фа',
  'F#': 'Фа♯',
  G: 'Соль',
  'G#': 'Соль♯',
  A: 'Ля',
  'A#': 'Ля♯',
  B: 'Си',
};

export interface GuitarStringDef {
  stringNumber: 1 | 2 | 3 | 4 | 5 | 6;
  name: string;
  ruName: string;
  midi: number;
  frequency: number;
  gauge: number;
}

/**
 * Standard 6-string guitar tuning (E2 - A2 - D3 - G3 - B3 - E4)
 * Ordered from string 1 (thinnest, top visually in tab view) to string 6 (thickest, bottom)
 */
export const STANDARD_STRINGS: GuitarStringDef[] = [
  { stringNumber: 1, name: 'E4', ruName: 'Ми (1-я)', midi: 64, frequency: 329.63, gauge: 1.5 },
  { stringNumber: 2, name: 'B3', ruName: 'Си (2-я)', midi: 59, frequency: 246.94, gauge: 2.0 },
  { stringNumber: 3, name: 'G3', ruName: 'Соль (3-я)', midi: 55, frequency: 196.0, gauge: 2.6 },
  { stringNumber: 4, name: 'D3', ruName: 'Ре (4-я)', midi: 50, frequency: 146.83, gauge: 3.3 },
  { stringNumber: 5, name: 'A2', ruName: 'Ля (5-я)', midi: 45, frequency: 110.0, gauge: 4.1 },
  { stringNumber: 6, name: 'E2', ruName: 'Ми (6-я)', midi: 40, frequency: 82.41, gauge: 5.0 },
];

export const STRING_BY_NUMBER: Record<number, GuitarStringDef> = Object.fromEntries(
  STANDARD_STRINGS.map((s) => [s.stringNumber, s])
);

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function frequencyToExactMidi(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

export function midiToNoteInfo(midi: number): {
  note: string;
  ruNote: string;
  octave: number;
  fullName: string;
} {
  const rounded = Math.round(midi);
  const noteIdx = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  const note = NOTE_NAMES[noteIdx];
  return {
    note,
    ruNote: NOTE_NAMES_RU[note] ?? note,
    octave,
    fullName: `${note}${octave}`,
  };
}

/**
 * Returns the 6 open-string definitions shifted by semitoneOffset
 * (0 = Standard Guitar E2–E4, +5 = Guitalele A2–D3–G3–C4–E4–A4)
 */
export function getStringsForOffset(semitoneOffset = 0): GuitarStringDef[] {
  if (semitoneOffset === 0) return STANDARD_STRINGS;
  return STANDARD_STRINGS.map((s) => {
    const midi = s.midi + semitoneOffset;
    const info = midiToNoteInfo(midi);
    return {
      ...s,
      midi,
      name: info.fullName,
      ruName: `${info.ruNote} (${s.stringNumber}-я)`,
      frequency: midiToFrequency(midi),
    };
  });
}

export function fretToMidi(
  stringNumber: number,
  fret: number,
  semitoneOffset = 0
): number {
  const open = STRING_BY_NUMBER[stringNumber];
  if (!open) return 40 + semitoneOffset;
  return open.midi + semitoneOffset + fret;
}

export function fretToNoteName(
  stringNumber: number,
  fret: number,
  semitoneOffset = 0
): string {
  return midiToNoteInfo(fretToMidi(stringNumber, fret, semitoneOffset)).fullName;
}

export function centsBetweenFrequencies(measuredFreq: number, targetFreq: number): number {
  return 1200 * Math.log2(measuredFreq / targetFreq);
}

export interface FretPosition {
  string: 1 | 2 | 3 | 4 | 5 | 6;
  fret: number;
}

export function findPositionsForMidi(
  midi: number,
  maxFret = 12,
  semitoneOffset = 0
): FretPosition[] {
  const positions: FretPosition[] = [];
  for (const s of STANDARD_STRINGS) {
    const fret = midi - (s.midi + semitoneOffset);
    if (fret >= 0 && fret <= maxFret) {
      positions.push({ string: s.stringNumber, fret });
    }
  }
  return positions;
}

export function pickBestPositionForMidi(
  midi: number,
  preferredTarget?: { string: number; fret: number } | null,
  maxFret = 12,
  semitoneOffset = 0
): FretPosition | null {
  const candidates = findPositionsForMidi(midi, maxFret, semitoneOffset);
  if (candidates.length === 0) return null;

  if (preferredTarget) {
    const exact = candidates.find(
      (c) => c.string === preferredTarget.string && c.fret === preferredTarget.fret
    );
    if (exact) return exact;

    return candidates.sort((a, b) => {
      const distA =
        Math.abs(a.string - preferredTarget.string) * 2.5 +
        Math.abs(a.fret - preferredTarget.fret);
      const distB =
        Math.abs(b.string - preferredTarget.string) * 2.5 +
        Math.abs(b.fret - preferredTarget.fret);
      return distA - distB;
    })[0];
  }

  return candidates.sort((a, b) => a.fret - b.fret)[0];
}

export const FINGER_INFO: Record<
  0 | 1 | 2 | 3 | 4,
  { name: string; short: string; color: string; ring: string }
> = {
  0: { name: 'Открытая струна', short: '0', color: '#38bdf8', ring: '#7dd3fc' },
  1: { name: '1 — Указательный', short: '1', color: '#22c55e', ring: '#86efac' },
  2: { name: '2 — Средний', short: '2', color: '#f59e0b', ring: '#fcd34d' },
  3: { name: '3 — Безымянный', short: '3', color: '#a855f7', ring: '#d8b4fe' },
  4: { name: '4 — Мизинец', short: '4', color: '#f43f5e', ring: '#fda4af' },
};
