import { fretToMidi } from './musicTheory';
import type { ChordFretFinger, GuitarChordDef } from './chordEngine';

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };
export const CHORD_NAME_SOURCE =
  '[A-H][#b♯♭]?(?:maj7|m7|sus2|sus4|dim|add9|m|7|5)?(?:/[A-H][#b♯♭]?)?';

const INTERVALS: Record<string, number[]> = {
  '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11],
  sus2: [0, 2, 7], sus4: [0, 5, 7], '5': [0, 7], dim: [0, 3, 6], add9: [0, 2, 4, 7],
};

/** Лады и пальцы от 6-й струны к 1-й; x — не играть */
type Shape = [frets: string, fingers: string];

const OPEN_SHAPES: Record<string, Shape> = {
  D7: ['xx0212', '000213'], G7: ['320001', '320001'], C7: ['x32310', '032410'],
  B7: ['x21202', '021304'], Dm7: ['xx0211', '000211'], Dmaj7: ['xx0222', '000123'],
  Cmaj7: ['x32000', '032000'], Gmaj7: ['320002', '320001'], Dsus2: ['xx0230', '000130'],
  Dsus4: ['xx0233', '000123'], Cadd9: ['x32030', '021030'], Gadd9: ['300203', '200103'],
};

/** Передвижные формы: лады относительно баррэ */
const E_FORMS: Record<string, Shape> = {
  '': ['022100', '134211'], m: ['022000', '134111'], '7': ['020100', '131211'],
  m7: ['020000', '131111'], sus4: ['022200', '123411'], maj7: ['0x110x', '103420'],
  '5': ['022xxx', '134000'],
};
const A_FORMS: Record<string, Shape> = {
  '': ['x02220', '012341'], m: ['x02210', '013421'], '7': ['x02020', '013141'],
  m7: ['x02010', '013121'], maj7: ['x02120', '013241'], sus2: ['x02200', '013411'],
  sus4: ['x02230', '012341'], '5': ['x022xx', '013400'], dim: ['x0121x', '012430'],
};

function toFingering([frets, fingers]: Shape, shift = 0): ChordFretFinger[] {
  return [...frets].map((ch, i) => {
    const fret = ch === 'x' ? -1 : Number(ch) + shift;
    return {
      string: (6 - i) as ChordFretFinger['string'],
      fret,
      finger: (fret > 0 ? Number(fingers[i]) : 0) as ChordFretFinger['finger'],
    };
  });
}

export function parseChordName(raw: string): { root: string; rootPc: number; suffix: string } | null {
  const m = raw
    .trim()
    .replace('♯', '#')
    .replace('♭', 'b')
    .replace(/\/.*$/, '')
    .match(/^([A-H])([#b]?)(.*)$/);
  if (!m) return null;
  const rootPc = (LETTER_PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
  const root = `${m[1] === 'H' ? 'B' : m[1]}${m[2]}`;
  const suffix = m[3].replace(/^min/, 'm').replace(/^M7$/, 'maj7').replace(/^sus$/, 'sus4');
  return { root, rootPc, suffix };
}

export function buildChordDef(name: string): GuitarChordDef | null {
  const parsed = parseChordName(name);
  if (!parsed || !(parsed.suffix in INTERVALS)) return null;
  const { root, rootPc, suffix } = parsed;
  const canonical = `${root}${suffix}`;

  let fingering: ChordFretFinger[] | null = null;
  let barreFret = 0;
  if (OPEN_SHAPES[canonical]) {
    fingering = toFingering(OPEN_SHAPES[canonical]);
  } else {
    const options = [
      { shape: E_FORMS[suffix], fret: (rootPc - 4 + 12) % 12 },
      { shape: A_FORMS[suffix], fret: (rootPc - 9 + 12) % 12 },
    ].filter((o) => o.shape);
    if (options.length === 0) return null;
    const best = options.reduce((a, b) => (b.fret < a.fret ? b : a));
    fingering = toFingering(best.shape, best.fret);
    barreFret = best.fret;
  }

  return {
    id: canonical,
    name: canonical,
    ruName: canonical,
    difficulty: barreFret > 0 ? 'intermediate' : 'easy',
    chordType: suffix === '5' ? 'power' : 'open',
    rootPc,
    // Только реально звучащие ноты: в открытом C7, например, квинты нет, и ждать её от гитары нельзя
    pitchClasses: INTERVALS[suffix]
      .map((i) => (rootPc + i) % 12)
      .filter((pc) => fingering.some((f) => f.fret >= 0 && fretToMidi(f.string, f.fret) % 12 === pc)),
    fingering,
    tip:
      barreFret > 0 && suffix !== '5'
        ? `Баррэ на ${barreFret}-м ладу: указательный палец лежит вдоль порожка.`
        : 'Проверьте каждую струну по отдельности, затем ударьте боем.',
  };
}
