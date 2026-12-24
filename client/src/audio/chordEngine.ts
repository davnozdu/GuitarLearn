import { buildChordDef } from './chordShapes';
import { NOTE_NAMES, fretToMidi, type TuningOffset } from './musicTheory';

export interface ChordFretFinger {
  string: 1 | 2 | 3 | 4 | 5 | 6;
  /** -1 = muted (X), 0 = open (O), 1..12 = fret */
  fret: number;
  finger: 0 | 1 | 2 | 3 | 4;
}

export interface GuitarChordDef {
  id: string;
  name: string;
  ruName: string;
  difficulty: 'beginner' | 'easy' | 'intermediate';
  chordType?: 'open' | 'power';
  /** Pitch classes 0=C .. 11=B belonging to the chord */
  pitchClasses: number[];
  /** Root pitch class 0..11 */
  rootPc: number;
  /** Fingering from 6th string to 1st string */
  fingering: ChordFretFinger[];
  tip: string;
}

export const CHORD_LIBRARY: GuitarChordDef[] = [
  {
    id: 'Em',
    name: 'Em',
    ruName: 'Ми минор',
    difficulty: 'beginner',
    pitchClasses: [4, 7, 11], // E, G, B
    rootPc: 4,
    fingering: [
      { string: 6, fret: 0, finger: 0 },
      { string: 5, fret: 2, finger: 2 },
      { string: 4, fret: 2, finger: 3 },
      { string: 3, fret: 0, finger: 0 },
      { string: 2, fret: 0, finger: 0 },
      { string: 1, fret: 0, finger: 0 },
    ],
    tip: 'Самый простой аккорд: всего 2 пальца (средний и безымянный на 2-м ладу). Играются все 6 струн.',
  },
  {
    id: 'Am',
    name: 'Am',
    ruName: 'Ля минор',
    difficulty: 'beginner',
    pitchClasses: [9, 0, 4], // A, C, E
    rootPc: 9,
    fingering: [
      { string: 6, fret: -1, finger: 0 },
      { string: 5, fret: 0, finger: 0 },
      { string: 4, fret: 2, finger: 2 },
      { string: 3, fret: 2, finger: 3 },
      { string: 2, fret: 1, finger: 1 },
      { string: 1, fret: 0, finger: 0 },
    ],
    tip: '6-ю струну не задеваем. Указательный (1) держите вертикально, чтобы не заглушить 1-ю открытую струну.',
  },
  {
    id: 'C',
    name: 'C',
    ruName: 'До мажор',
    difficulty: 'beginner',
    pitchClasses: [0, 4, 7], // C, E, G
    rootPc: 0,
    fingering: [
      { string: 6, fret: -1, finger: 0 },
      { string: 5, fret: 3, finger: 3 },
      { string: 4, fret: 2, finger: 2 },
      { string: 3, fret: 0, finger: 0 },
      { string: 2, fret: 1, finger: 1 },
      { string: 1, fret: 0, finger: 0 },
    ],
    tip: 'Переход Am → C очень простой: нужно переставить только безымянный палец (3) на 3-й лад 5-й струны!',
  },
  {
    id: 'G',
    name: 'G',
    ruName: 'Соль мажор',
    difficulty: 'beginner',
    pitchClasses: [7, 11, 2], // G, B, D
    rootPc: 7,
    fingering: [
      { string: 6, fret: 3, finger: 2 },
      { string: 5, fret: 2, finger: 1 },
      { string: 4, fret: 0, finger: 0 },
      { string: 3, fret: 0, finger: 0 },
      { string: 2, fret: 0, finger: 0 },
      { string: 1, fret: 3, finger: 3 },
    ],
    tip: 'Звучат все 6 струн. Следите, чтобы средний палец (2) на 6-й струне не касался 5-й струны.',
  },
  {
    id: 'D',
    name: 'D',
    ruName: 'Ре мажор',
    difficulty: 'beginner',
    pitchClasses: [2, 6, 9], // D, F#, A
    rootPc: 2,
    fingering: [
      { string: 6, fret: -1, finger: 0 },
      { string: 5, fret: -1, finger: 0 },
      { string: 4, fret: 0, finger: 0 },
      { string: 3, fret: 2, finger: 1 },
      { string: 2, fret: 3, finger: 3 },
      { string: 1, fret: 2, finger: 2 },
    ],
    tip: 'Играются только нижние 4 струны (4–1). Треугольник из трёх пальцев на 2-м и 3-м ладах.',
  },
  {
    id: 'E',
    name: 'E',
    ruName: 'Ми мажор',
    difficulty: 'beginner',
    pitchClasses: [4, 8, 11], // E, G#, B
    rootPc: 4,
    fingering: [
      { string: 6, fret: 0, finger: 0 },
      { string: 5, fret: 2, finger: 2 },
      { string: 4, fret: 2, finger: 3 },
      { string: 3, fret: 1, finger: 1 },
      { string: 2, fret: 0, finger: 0 },
      { string: 1, fret: 0, finger: 0 },
    ],
    tip: 'Точно такая же аппликатура, как Am, только на одну струну выше (ближе к вам). Звучат все 6 струн.',
  },
  {
    id: 'A',
    name: 'A',
    ruName: 'Ля мажор',
    difficulty: 'easy',
    pitchClasses: [9, 1, 4], // A, C#, E
    rootPc: 9,
    fingering: [
      { string: 6, fret: -1, finger: 0 },
      { string: 5, fret: 0, finger: 0 },
      { string: 4, fret: 2, finger: 1 },
      { string: 3, fret: 2, finger: 2 },
      { string: 2, fret: 2, finger: 3 },
      { string: 1, fret: 0, finger: 0 },
    ],
    tip: 'Три пальца плотно на 2-м ладу (4, 3, 2 струны). 6-ю струну не играем.',
  },
  {
    id: 'Dm',
    name: 'Dm',
    ruName: 'Ре минор',
    difficulty: 'easy',
    pitchClasses: [2, 5, 9], // D, F, A
    rootPc: 2,
    fingering: [
      { string: 6, fret: -1, finger: 0 },
      { string: 5, fret: -1, finger: 0 },
      { string: 4, fret: 0, finger: 0 },
      { string: 3, fret: 2, finger: 2 },
      { string: 2, fret: 3, finger: 3 },
      { string: 1, fret: 1, finger: 1 },
    ],
    tip: 'Играются 4 нижние струны (4–1). Отлично звучит в паре с Am и E.',
  },
  {
    id: 'Fmaj7',
    name: 'Fmaj7',
    ruName: 'Фа мажор (лёгкий)',
    difficulty: 'easy',
    pitchClasses: [5, 9, 0, 4], // F, A, C, E
    rootPc: 5,
    fingering: [
      { string: 6, fret: -1, finger: 0 },
      { string: 5, fret: -1, finger: 0 },
      { string: 4, fret: 3, finger: 3 },
      { string: 3, fret: 2, finger: 2 },
      { string: 2, fret: 1, finger: 1 },
      { string: 1, fret: 0, finger: 0 },
    ],
    tip: 'Отличная замена сложному баррэ F на старте: лесенка из пальцев 1-2-3, 1-я струна открытая.',
  },
  {
    id: 'E5',
    name: 'E5',
    ruName: 'Ми пауэр-аккорд (рок)',
    difficulty: 'beginner',
    chordType: 'power',
    pitchClasses: [4, 11], // E, B
    rootPc: 4,
    fingering: [
      { string: 6, fret: 0, finger: 0 },
      { string: 5, fret: 2, finger: 1 },
      { string: 4, fret: 2, finger: 3 },
      { string: 3, fret: -1, finger: 0 },
      { string: 2, fret: -1, finger: 0 },
      { string: 1, fret: -1, finger: 0 },
    ],
    tip: 'Базовый рок-аккорд для электрогитары: бейте только по 6–4 струнам, нижние струны слегка глушите ладонью.',
  },
  {
    id: 'A5',
    name: 'A5',
    ruName: 'Ля пауэр-аккорд (рок)',
    difficulty: 'beginner',
    chordType: 'power',
    pitchClasses: [9, 4], // A, E
    rootPc: 9,
    fingering: [
      { string: 6, fret: -1, finger: 0 },
      { string: 5, fret: 0, finger: 0 },
      { string: 4, fret: 2, finger: 1 },
      { string: 3, fret: 2, finger: 3 },
      { string: 2, fret: -1, finger: 0 },
      { string: 1, fret: -1, finger: 0 },
    ],
    tip: 'Открытая 5-я струна + 2-й лад на 4-й и 3-й струнах. Мощно звучит на электрогитаре с кранчем!',
  },
  {
    id: 'G5',
    name: 'G5',
    ruName: 'Соль пауэр-аккорд',
    difficulty: 'easy',
    chordType: 'power',
    pitchClasses: [7, 2], // G, D
    rootPc: 7,
    fingering: [
      { string: 6, fret: 3, finger: 1 },
      { string: 5, fret: 5, finger: 3 },
      { string: 4, fret: 5, finger: 4 },
      { string: 3, fret: -1, finger: 0 },
      { string: 2, fret: -1, finger: 0 },
      { string: 1, fret: -1, finger: 0 },
    ],
    tip: 'Передвижная форма пауэр-аккорда (1-й палец на 3-м ладу, 3-й и 4-й на 5-м). Эту же форму можно двигать по всему грифу!',
  },
  {
    id: 'C5',
    name: 'C5',
    ruName: 'До пауэр-аккорд',
    difficulty: 'easy',
    chordType: 'power',
    pitchClasses: [0, 7], // C, G
    rootPc: 0,
    fingering: [
      { string: 6, fret: -1, finger: 0 },
      { string: 5, fret: 3, finger: 1 },
      { string: 4, fret: 5, finger: 3 },
      { string: 3, fret: 5, finger: 4 },
      { string: 2, fret: -1, finger: 0 },
      { string: 1, fret: -1, finger: 0 },
    ],
    tip: 'Та же форма квинты от 5-й струны (3–5 лады). Кончиком указательного пальца слегка приглушайте 6-ю струну.',
  },
  {
    id: 'D5',
    name: 'D5',
    ruName: 'Ре пауэр-аккорд',
    difficulty: 'easy',
    chordType: 'power',
    pitchClasses: [2, 9], // D, A
    rootPc: 2,
    fingering: [
      { string: 6, fret: -1, finger: 0 },
      { string: 5, fret: 5, finger: 1 },
      { string: 4, fret: 7, finger: 3 },
      { string: 3, fret: 7, finger: 4 },
      { string: 2, fret: -1, finger: 0 },
      { string: 1, fret: -1, finger: 0 },
    ],
    tip: 'Просто сдвиньте форму C5 на 2 лада правее (5–7 лады) — и вы уже играете рок-связки!',
  },
];

/** Аппликатура по имени: сначала библиотека, затем открытые формы и баррэ. null — аккорд неизвестен. */
export function findChordDef(name: string): GuitarChordDef | null {
  const built = buildChordDef(name);
  if (!built) return null;
  return CHORD_LIBRARY.find((c) => c.name === built.name) ?? built;
}

export const CHORD_PROGRESSIONS: {
  id: string;
  name: string;
  subtitle: string;
  chords: string[];
  bpm: number;
  chordType?: 'open' | 'power';
}[] = [
  {
    id: 'prog-em-am',
    name: 'Связка 1: Em ↔ Am',
    subtitle: 'Первая смена аккордов для самых начинающих',
    chords: ['Em', 'Am', 'Em', 'Am'],
    bpm: 56,
    chordType: 'open',
  },
  {
    id: 'prog-am-c-g-em',
    name: 'Связка 2: Am → C → G → Em',
    subtitle: 'Популярнейшая поп/рок-прогрессия (сотни песен)',
    chords: ['Am', 'C', 'G', 'Em'],
    bpm: 64,
    chordType: 'open',
  },
  {
    id: 'prog-g-d-em-c',
    name: 'Связка 3: G → D → Em → C',
    subtitle: 'Классическая «золотая» четвёрка аккордов',
    chords: ['G', 'D', 'Em', 'C'],
    bpm: 68,
    chordType: 'open',
  },
  {
    id: 'prog-am-dm-e-am',
    name: 'Связка 4: Am → Dm → E → Am',
    subtitle: 'Дворовый и классический минорный квадрат',
    chords: ['Am', 'Dm', 'E', 'Am'],
    bpm: 64,
    chordType: 'open',
  },
  {
    id: 'prog-rock-power',
    name: 'Рок-связка (Электро): E5 → G5 → A5 → C5',
    subtitle: 'Классические пауэр-аккорды для электрогитары',
    chords: ['E5', 'G5', 'A5', 'C5'],
    bpm: 76,
    chordType: 'power',
  },
  {
    id: 'prog-punk-power',
    name: 'Драйв-связка (Электро): A5 → C5 → D5 → E5',
    subtitle: 'Быстрые переходы квинтами по грифу',
    chords: ['A5', 'C5', 'D5', 'E5'],
    bpm: 84,
    chordType: 'power',
  },
];

export interface ChordDetectionResult {
  /** Normalized 12-element chromagram (0=C .. 11=B), values 0..1 */
  chroma: number[];
  /** Best matching chord across library */
  detectedChord: string | null;
  /** Confidence 0..1 of detectedChord */
  confidence: number;
  /** Per-target-chord evaluation helper */
  scoreForChord: (chord: GuitarChordDef) => {
    score: number;        // 0..1
    presentNotes: string[];
    missingNotes: string[];
  };
}

/**
 * Extract 12-bin guitar chromagram from AnalyserNode dB FFT data (75 Hz .. 1600 Hz)
 */
export function extractGuitarChroma(
  freqDataDb: Float32Array,
  sampleRate: number,
  fftSize: number
): number[] {
  const chroma = new Array<number>(12).fill(0);
  const binWidth = sampleRate / fftSize;

  const minBin = Math.max(1, Math.floor(75 / binWidth));
  const maxBin = Math.min(freqDataDb.length - 1, Math.ceil(2100 / binWidth));

  // Find noise floor dynamically to handle both quiet acoustic mics & hot USB interfaces
  let peakDb = -100;
  for (let i = minBin; i <= maxBin; i++) {
    if (freqDataDb[i] > peakDb) peakDb = freqDataDb[i];
  }
  if (peakDb < -62) {
    return chroma;
  }

  const floorDb = Math.max(-72, peakDb - 34);

  for (let i = minBin; i <= maxBin; i++) {
    const db = freqDataDb[i];
    if (db < floorDb) continue;

    // Emphasize spectral peaks over broad room noise
    const prev = freqDataDb[i - 1];
    const next = freqDataDb[i + 1];
    const isPeak = db >= prev && db >= next;
    const peakBoost = isPeak ? 1.5 : 0.45;

    const freq = i * binWidth;
    const exactMidi = 69 + 12 * Math.log2(freq / 440);
    const nearestMidi = Math.round(exactMidi);
    const centsDist = Math.abs(exactMidi - nearestMidi) * 100;

    // Ignore energy far between semitones
    if (centsDist > 42) continue;

    const pc = ((nearestMidi % 12) + 12) % 12;
    // Slight weight toward guitar fundamental/lower-mid range (82..550 Hz)
    const rangeWeight = freq < 550 ? 1.25 : 0.75;
    const linAmp = Math.pow(10, (db - floorDb) / 20);
    chroma[pc] += linAmp * peakBoost * rangeWeight;
  }

  const maxVal = Math.max(...chroma);
  if (maxVal > 0) {
    for (let i = 0; i < 12; i++) {
      chroma[i] = chroma[i] / maxVal;
    }
  }
  return chroma;
}

/**
 * Transposes a standard guitar chord shape by semitoneOffset (e.g. +5 for Guitalele A–D–G–C–E–A).
 * Keeps the exact same finger shape while updating the sounding pitch classes and sounding chord name!
 */
export function transposeChordDef(
  chord: GuitarChordDef,
  tuning: TuningOffset = 0
): GuitarChordDef & { shapeName: string } {
  if (typeof tuning !== 'number') {
    // В Drop D / Open G та же аппликатура звучит иначе: берём ноты, которые реально прозвучат
    const named = transposeChordDef(chord, tuning.base);
    const sounding = chord.fingering
      .filter((f) => f.fret >= 0)
      .map((f) => fretToMidi(f.string, f.fret, tuning) % 12);
    return { ...named, pitchClasses: [...new Set(sounding)] };
  }
  const semitoneOffset = tuning;
  if (semitoneOffset === 0) {
    return { ...chord, shapeName: chord.name };
  }
  const shiftedRoot = ((chord.rootPc + semitoneOffset) % 12 + 12) % 12;
  const shiftedPcs = chord.pitchClasses.map(
    (pc) => ((pc + semitoneOffset) % 12 + 12) % 12
  );
  // Preserve chord suffix (m, 5, maj7, etc.) while transposing the root note letter
  const suffix = chord.name.replace(/^[A-G][#b]?/, '');
  const soundingName = `${NOTE_NAMES[shiftedRoot]}${suffix}`;
  return {
    ...chord,
    name: soundingName,
    shapeName: chord.name,
    ruName: `${soundingName} (аппликатура ${chord.name})`,
    rootPc: shiftedRoot,
    pitchClasses: shiftedPcs,
  };
}

/** Похоже ли звучание на любой аккорд библиотеки (каподастр и строй здесь не важны) */
export function looksLikeChord(chroma: number[]): boolean {
  const strong = chroma.filter((v) => v >= 0.24).length;
  if (strong < 2) return false;
  for (let shift = 0; shift < 12; shift++) {
    if (analyzeChroma(chroma, shift).confidence >= 0.62) return true;
  }
  return false;
}

export function analyzeChroma(
  chroma: number[],
  tuning: TuningOffset = 0
): ChordDetectionResult {
  const energy = chroma.reduce((a, b) => a + b, 0);

  const scoreForChord = (chord: GuitarChordDef) => {
    if (energy < 0.01) {
      return {
        score: 0,
        presentNotes: [],
        missingNotes: chord.pitchClasses.map((pc) => NOTE_NAMES[pc]),
      };
    }

    const chordSet = new Set(chord.pitchClasses);
    let inChordEnergy = 0;
    let outChordEnergy = 0;
    let presentCount = 0;
    const presentNotes: string[] = [];
    const missingNotes: string[] = [];

    for (let pc = 0; pc < 12; pc++) {
      const val = chroma[pc];
      if (chordSet.has(pc)) {
        // Root gets slight bonus
        const w = pc === chord.rootPc ? 1.3 : 1.0;
        inChordEnergy += val * w;
        if (val >= 0.24) {
          presentCount += 1;
          presentNotes.push(NOTE_NAMES[pc]);
        } else {
          missingNotes.push(NOTE_NAMES[pc]);
        }
      } else {
        outChordEnergy += val;
      }
    }

    const coverage = presentCount / chord.pitchClasses.length;
    const purity = inChordEnergy / (inChordEnergy + outChordEnergy * 1.15 + 0.001);
    const rootBonus = chroma[chord.rootPc] >= 0.3 ? 0.1 : 0;
    const score = Math.max(0, Math.min(1, coverage * 0.52 + purity * 0.42 + rootBonus));

    return { score, presentNotes, missingNotes };
  };

  if (energy < 0.01) {
    return {
      chroma,
      detectedChord: null,
      confidence: 0,
      scoreForChord,
    };
  }

  let bestName: string | null = null;
  let bestScore = 0;
  for (const rawChord of CHORD_LIBRARY) {
    const ch = transposeChordDef(rawChord, tuning);
    const { score } = scoreForChord(ch);
    if (score > bestScore) {
      bestScore = score;
      bestName = ch.name;
    }
  }

  return {
    chroma,
    detectedChord: bestScore >= 0.56 ? bestName : null,
    confidence: bestScore,
    scoreForChord,
  };
}
