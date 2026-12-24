import type { NoteStep } from '../../../shared/types';
import { CHORD_LIBRARY, transposeChordDef } from './chordEngine';
import { fretToMidi, midiToNoteInfo, type TuningOffset } from './musicTheory';

export interface TranscribedNote {
  startSec: number;
  durationSec: number;
  midi: number;
  noteName: string;
  ruNoteName: string;
  amplitude: number;
  hasBend: boolean;
}

export interface SpotifyBasicPitchResult {
  durationSec: number;
  estimatedBpm: number;
  notes: TranscribedNote[];
  guitarSteps: NoteStep[];
  detectedChords: string[];
  bendCount: number;
  maxPolyphony: number;
  pitchRange: string;
  avgConfidence: number;
  sourceMode: 'local' | 'cdn';
}

const BASIC_PITCH_SAMPLE_RATE = 22050;
const LOCAL_MODEL_URL = '/basic-pitch/model/model.json';
const CDN_MODEL_URL =
  'https://unpkg.com/@spotify/basic-pitch@1.0.1/model/model.json';

/** Настоящая модель, а не HTML-страница приложения с кодом 200 */
async function isModelAvailable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    const manifest = (await res.json()) as { weightsManifest?: unknown };
    return Array.isArray(manifest.weightsManifest);
  } catch {
    return false;
  }
}

/**
 * Decodes any browser-supported audio (MP3, WAV, M4A, WebM, OGG) and resamples to 22050 Hz mono Float32Array
 * required by Spotify Basic Pitch. Caps analysis window to 60 seconds for crisp on-device speed.
 */
async function decodeToMono22050(arrayBuffer: ArrayBuffer): Promise<{
  mono: Float32Array;
  durationSec: number;
}> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const tempCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await tempCtx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    tempCtx.close().catch(() => {});
  }

  const cappedDur = Math.min(60, decoded.duration);
  const targetFrames = Math.max(1, Math.ceil(cappedDur * BASIC_PITCH_SAMPLE_RATE));
  const offline = new OfflineAudioContext(1, targetFrames, BASIC_PITCH_SAMPLE_RATE);

  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0, 0, cappedDur);

  const rendered = await offline.startRendering();
  return {
    mono: rendered.getChannelData(0),
    durationSec: cappedDur,
  };
}

/**
 * Optimal beginner-friendly guitar fingering DP solver (client-side twin of server midiConverter)
 */
function notesToGuitarTabSteps(
  notes: TranscribedNote[],
  estimatedBpm: number,
  semitoneOffset: TuningOffset = 0,
  maxSteps = 96
): NoteStep[] {
  if (notes.length === 0) return [];

  // Collapse simultaneous chord attacks to highest melodic voice for single-line tablature
  const sorted = [...notes].sort((a, b) => a.startSec - b.startSec || b.midi - a.midi);
  const attacks: { startSec: number; endSec: number; midi: number }[] = [];
  for (const n of sorted) {
    const last = attacks[attacks.length - 1];
    if (last && n.startSec - last.startSec < 0.065) {
      last.midi = Math.max(last.midi, n.midi);
      continue;
    }
    if (attacks.length > maxSteps) break;
    attacks.push({ startSec: n.startSec, endSec: n.startSec + n.durationSec, midi: n.midi });
  }
  const melodic = attacks.slice(0, maxSteps).map((n, i) => {
    const gapSec = Math.max(0.12, (attacks[i + 1]?.startSec ?? n.endSec) - n.startSec);
    const rawBeats = (gapSec * estimatedBpm) / 60;
    const beats = rawBeats <= 0.65 ? 0.5 : rawBeats <= 1.4 ? 1 : rawBeats <= 2.4 ? 2 : 3;
    return { midi: n.midi, beats };
  });

  const minG = fretToMidi(6, 0, semitoneOffset);
  const maxG = fretToMidi(1, 12, semitoneOffset);

  // Auto-octave align into playable guitar range
  const midis = melodic.map((m) => {
    let v = m.midi;
    while (v < minG) v += 12;
    while (v > maxG) v -= 12;
    return v;
  });

  const layers = midis.map((m) => {
    const cands: { string: 1 | 2 | 3 | 4 | 5 | 6; fret: number; cost: number }[] = [];
    for (const s of [1, 2, 3, 4, 5, 6] as const) {
      const f = m - (fretToMidi(s, 0, semitoneOffset));
      if (f >= 0 && f <= 15) {
        const cost = f === 0 ? 0 : f <= 4 ? f * 0.55 : 2.5 + (f - 4) * 1.15;
        cands.push({ string: s, fret: f, cost });
      }
    }
    return cands.length > 0
      ? cands
      : [{ string: 1 as const, fret: Math.max(0, Math.min(15, m - fretToMidi(1, 0, semitoneOffset))), cost: 10 }];
  });

  const dpCost: number[][] = [layers[0].map((c) => c.cost)];
  const dpPrev: number[][] = [layers[0].map(() => -1)];

  for (let i = 1; i < layers.length; i++) {
    const rowC: number[] = [];
    const rowP: number[] = [];
    for (let j = 0; j < layers[i].length; j++) {
      const curr = layers[i][j];
      let bestC = Infinity;
      let bestK = 0;
      for (let k = 0; k < layers[i - 1].length; k++) {
        const prev = layers[i - 1][k];
        const fDist = curr.fret === 0 || prev.fret === 0 ? 0.4 : Math.abs(curr.fret - prev.fret);
        const sDist = Math.abs(curr.string - prev.string);
        const tot = dpCost[i - 1][k] + curr.cost + fDist * 1.2 + sDist * 0.65;
        if (tot < bestC) {
          bestC = tot;
          bestK = k;
        }
      }
      rowC.push(bestC);
      rowP.push(bestK);
    }
    dpCost.push(rowC);
    dpPrev.push(rowP);
  }

  const chosen = new Array<{ string: 1 | 2 | 3 | 4 | 5 | 6; fret: number }>(layers.length);
  let bestLast = 0;
  for (let j = 1; j < dpCost[dpCost.length - 1].length; j++) {
    if (dpCost[dpCost.length - 1][j] < dpCost[dpCost.length - 1][bestLast]) bestLast = j;
  }
  let cur = bestLast;
  for (let i = layers.length - 1; i >= 0; i--) {
    chosen[i] = layers[i][cur];
    cur = dpPrev[i][cur];
  }

  let anchor = 1;
  return chosen.map((p, idx) => {
    if (p.fret > 0 && (p.fret < anchor || p.fret > anchor + 3)) {
      anchor = Math.max(1, p.fret - 1);
    }
    const rel = p.fret === 0 ? 0 : p.fret - anchor + 1;
    const finger = (p.fret === 0 ? 0 : Math.max(1, Math.min(4, rel))) as 0 | 1 | 2 | 3 | 4;
    const beats = melodic[idx].beats;
    return {
      string: p.string,
      fret: p.fret,
      finger,
      ...(beats !== 1 ? { beats } : {}),
    };
  });
}

function detectChordsFromPolyNotes(
  notes: TranscribedNote[],
  semitoneOffset: TuningOffset = 0
): { chords: string[]; maxPolyphony: number } {
  if (notes.length === 0) return { chords: [], maxPolyphony: 0 };

  // Bucket overlapping notes into 350ms harmonic slices
  const maxTime = Math.max(...notes.map((n) => n.startSec + n.durationSec));
  const found: string[] = [];
  let maxPoly = 1;
  const transposedLib = CHORD_LIBRARY.map((c) => transposeChordDef(c, semitoneOffset));

  for (let t = 0; t < maxTime; t += 0.35) {
    const active = notes.filter((n) => n.startSec <= t + 0.15 && n.startSec + n.durationSec >= t);
    maxPoly = Math.max(maxPoly, active.length);
    if (active.length < 3) continue;

    const pcs = new Set(active.map((n) => ((n.midi % 12) + 12) % 12));
    let bestName: string | null = null;
    let bestOverlap = 0;
    for (const ch of transposedLib) {
      const hits = ch.pitchClasses.filter((pc) => pcs.has(pc)).length;
      const ratio = hits / ch.pitchClasses.length;
      if (ratio >= 0.99 && hits > bestOverlap) {
        bestOverlap = hits;
        bestName = ch.name;
      }
    }
    if (bestName && found[found.length - 1] !== bestName) {
      found.push(bestName);
    }
  }

  return { chords: found.slice(0, 16), maxPolyphony: maxPoly };
}

// Cache loaded Spotify BasicPitch singleton instance across analyses
let cachedBpPromise: Promise<{
  bp: import('@spotify/basic-pitch').BasicPitch;
  mod: typeof import('@spotify/basic-pitch');
  sourceMode: 'local' | 'cdn';
}> | null = null;

async function getBasicPitchInstance() {
  if (!cachedBpPromise) {
    cachedBpPromise = (async () => {
      const mod = await import('@spotify/basic-pitch');
      const hasLocal = await isModelAvailable(LOCAL_MODEL_URL);
      const modelUrl = hasLocal ? LOCAL_MODEL_URL : CDN_MODEL_URL;
      const bp = new mod.BasicPitch(modelUrl);
      await bp.model;
      return { bp, mod, sourceMode: hasLocal ? ('local' as const) : ('cdn' as const) };
    })();
    // Неудачную загрузку не запоминаем: следующая попытка начнётся заново
    cachedBpPromise.catch(() => {
      cachedBpPromise = null;
    });
  }
  return cachedBpPromise;
}

/**
 * Runs Spotify's on-device polyphonic Basic Pitch neural network directly in the user's browser!
 * Supports MP3/WAV/M4A/WebM Files, Blobs, or server recording URLs.
 */
export async function transcribeAudioWithSpotifyAI(
  source: File | Blob | string,
  opts?: {
    semitoneOffset?: TuningOffset;
    maxNotes?: number;
    onProgress?: (pct: number, stage: string) => void;
  }
): Promise<SpotifyBasicPitchResult> {
  const semitoneOffset = opts?.semitoneOffset ?? 0;
  opts?.onProgress?.(5, 'Загрузка аудио и декодирование...');

  let arrayBuf: ArrayBuffer;
  if (typeof source === 'string') {
    const res = await fetch(source, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`Не удалось загрузить аудиозапись (HTTP ${res.status})`);
    arrayBuf = await res.arrayBuffer();
  } else {
    arrayBuf = await source.arrayBuffer();
  }

  opts?.onProgress?.(18, 'Ресемплинг в 22.05 кГц (моно)...');
  const { mono, durationSec } = await decodeToMono22050(arrayBuf);

  opts?.onProgress?.(28, 'Загрузка нейросети Spotify Basic Pitch (~1 МБ)...');
  const { bp, mod, sourceMode } = await getBasicPitchInstance();

  const frames: number[][] = [];
  const onsets: number[][] = [];
  const contours: number[][] = [];

  opts?.onProgress?.(35, 'Нейросеть Spotify распознаёт полифонические ноты...');
  await bp.evaluateModel(
    mono,
    (f, o, c) => {
      frames.push(...f);
      onsets.push(...o);
      contours.push(...c);
    },
    (pct) => {
      const mapped = Math.min(92, Math.round(35 + pct * 57));
      opts?.onProgress?.(mapped, `Анализ Spotify Basic Pitch: ${Math.round(pct * 100)}%`);
    }
  );

  opts?.onProgress?.(94, 'Построение гитарной табулатуры и аккордов...');
  const rawPoly = mod.outputToNotesPoly(
    frames,
    onsets,
    0.5,   // onset threshold
    0.35,  // frame threshold
    5,     // min note length (~58 ms)
    true,  // infer onsets
    1250,  // max guitar frequency Hz
    72     // min guitar frequency Hz
  );
  const withBends = mod.addPitchBendsToNoteEvents(contours, rawPoly);
  const timed = mod.noteFramesToTime(withBends);

  const notes: TranscribedNote[] = timed
    .filter((n) => n.pitchMidi >= 36 && n.pitchMidi <= 88)
    .sort((a, b) => a.startTimeSeconds - b.startTimeSeconds)
    .map((n) => {
      const info = midiToNoteInfo(n.pitchMidi);
      const hasBend = Boolean(
        n.pitchBends && n.pitchBends.some((b) => Math.abs(b) >= 2)
      );
      return {
        startSec: Number(n.startTimeSeconds.toFixed(2)),
        durationSec: Number(n.durationSeconds.toFixed(2)),
        midi: n.pitchMidi,
        noteName: info.fullName,
        ruNoteName: `${info.ruNote}${info.octave}`,
        amplitude: Number(n.amplitude.toFixed(2)),
        hasBend,
      };
    });

  // Estimate BPM from median inter-onset interval
  const deltas: number[] = [];
  for (let i = 1; i < notes.length; i++) {
    const dt = notes[i].startSec - notes[i - 1].startSec;
    if (dt >= 0.2 && dt <= 1.5) deltas.push(dt);
  }
  let estimatedBpm = 84;
  if (deltas.length >= 3) {
    deltas.sort((a, b) => a - b);
    const med = deltas[Math.floor(deltas.length / 2)];
    estimatedBpm = Math.max(48, Math.min(160, Math.round(60 / med)));
  }

  const guitarSteps = notesToGuitarTabSteps(
    notes,
    estimatedBpm,
    semitoneOffset,
    opts?.maxNotes ?? 96
  );

  const { chords, maxPolyphony } = detectChordsFromPolyNotes(notes, semitoneOffset);
  const bendCount = notes.filter((n) => n.hasBend).length;
  const avgConfidence =
    notes.length > 0
      ? Math.round(
          (notes.reduce((a, n) => a + Math.min(1, n.amplitude), 0) / notes.length) * 100
        )
      : 0;

  let pitchRange = '—';
  if (notes.length > 0) {
    const minMidi = Math.min(...notes.map((n) => n.midi));
    const maxMidi = Math.max(...notes.map((n) => n.midi));
    pitchRange = `${midiToNoteInfo(minMidi).fullName} – ${midiToNoteInfo(maxMidi).fullName}`;
  }

  opts?.onProgress?.(100, 'Готово!');

  return {
    durationSec,
    estimatedBpm,
    notes,
    guitarSteps,
    detectedChords: chords,
    bendCount,
    maxPolyphony,
    pitchRange,
    avgConfidence,
    sourceMode,
  };
}
