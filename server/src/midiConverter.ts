import {
  TUNING_STRING_OFFSETS,
  type GuitarProParseResult,
  type GuitarProTrackSummary,
  type NoteStep,
  type StringNumber,
  type UserSettings,
} from '../../shared/types.js';

// Standard 6-string guitar open MIDI pitches: string 1 (high E4=64) .. string 6 (low E2=40)
const OPEN_STRING_MIDI: Record<1 | 2 | 3 | 4 | 5 | 6, number> = {
  1: 64,
  2: 59,
  3: 55,
  4: 50,
  5: 45,
  6: 40,
};

export type StringShift = number | Record<StringNumber, number>;

/** Реальный строй ученика: инструмент + каподастр + выбранный строй */
export function stringShiftFromSettings(
  settings: Pick<UserSettings, 'guitarType' | 'capoFret' | 'tuningPreset'>
): Record<StringNumber, number> {
  const base = (settings.guitarType === 'guitalele' ? 5 : 0) + (settings.capoFret || 0);
  const per = TUNING_STRING_OFFSETS[settings.tuningPreset] ?? TUNING_STRING_OFFSETS.standard;
  return {
    1: base + per[1], 2: base + per[2], 3: base + per[3],
    4: base + per[4], 5: base + per[5], 6: base + per[6],
  };
}

function openMidi(s: StringNumber, shift: StringShift): number {
  return OPEN_STRING_MIDI[s] + (typeof shift === 'number' ? shift : shift[s]);
}

/** Длительность до следующей ноты -> доли, которые понимает тренажёр */
export function quantizeBeats(rawBeats: number): number {
  return rawBeats <= 0.65 ? 0.5 : rawBeats <= 1.4 ? 1 : rawBeats <= 2.4 ? 2 : 3;
}

interface RawMidiNote {
  midi: number;
  startTick: number;
  durationTicks: number;
}

interface CandidatePos {
  string: 1 | 2 | 3 | 4 | 5 | 6;
  fret: number;
  cost: number;
}

function getGuitarCandidates(
  midi: number,
  shift: StringShift = 0,
  maxFret = 15
): CandidatePos[] {
  const out: CandidatePos[] = [];
  const strings: (1 | 2 | 3 | 4 | 5 | 6)[] = [1, 2, 3, 4, 5, 6];
  for (const s of strings) {
    const fret = midi - openMidi(s, shift);
    if (fret >= 0 && fret <= maxFret) {
      // Beginner-friendly cost: strongly favor open strings (0) and 1st position (1..4)
      const positionCost =
        fret === 0 ? 0 : fret <= 4 ? fret * 0.55 : 2.5 + (fret - 4) * 1.15;
      out.push({ string: s, fret, cost: positionCost });
    }
  }
  return out;
}

/**
 * Shifts a melodic sequence by octaves (+12 / -12) so the maximum number of notes
 * fall comfortably inside the beginner guitar register (E2..A4 / frets 0..7).
 */
function autoOctaveShiftForGuitar(
  midis: number[],
  shift: StringShift = 0
): number[] {
  if (midis.length === 0) return midis;
  const minGuitar = openMidi(6, shift);
  const maxGuitar = openMidi(1, shift) + 12; // up to fret 12 on 1st string
  const idealCenter = openMidi(3, shift) + 1; // around 3rd-2nd string, 1st position

  let bestShift = 0;
  let bestScore = Infinity;

  for (const octaveShift of [-24, -12, 0, 12, 24]) {
    let score = 0;
    for (const m of midis) {
      const shifted = m + octaveShift;
      if (shifted < minGuitar) score += 20 + (minGuitar - shifted) * 2;
      else if (shifted > maxGuitar) score += 20 + (shifted - maxGuitar) * 2;
      else score += Math.abs(shifted - idealCenter) * 0.35;
    }
    if (score < bestScore) {
      bestScore = score;
      bestShift = octaveShift;
    }
  }

  return midis.map((m) => {
    let v = m + bestShift;
    while (v < minGuitar) v += 12;
    while (v > maxGuitar) v -= 12;
    return v;
  });
}

function guessFingerForFret(fret: number, handAnchor: number): 0 | 1 | 2 | 3 | 4 {
  if (fret === 0) return 0;
  const rel = fret - handAnchor + 1;
  if (rel <= 1) return 1;
  if (rel === 2) return 2;
  if (rel === 3) return 3;
  return 4;
}

/**
 * Dynamic Programming optimal guitar fingering converter:
 * converts a sequence of MIDI notes into ergonomic beginner-friendly guitar tablature
 * minimizing hand shifts across the fretboard!
 */
export function midiSequenceToGuitarSteps(
  notes: { midi: number; beats?: number }[],
  shift: StringShift = 0
): NoteStep[] {
  if (notes.length === 0) return [];

  const shiftedMidis = autoOctaveShiftForGuitar(
    notes.map((n) => n.midi),
    shift
  );

  // Build candidate positions per step
  const layers: CandidatePos[][] = shiftedMidis.map((m) => {
    const cands = getGuitarCandidates(m, shift, 15);
    if (cands.length > 0) return cands;
    // Fallback clamp to nearest playable string
    return [{ string: 1, fret: Math.max(0, Math.min(15, m - openMidi(1, shift))), cost: 10 }];
  });

  // DP forward pass
  const dpCost: number[][] = [];
  const dpPrev: number[][] = [];

  dpCost.push(layers[0].map((c) => c.cost));
  dpPrev.push(layers[0].map(() => -1));

  for (let i = 1; i < layers.length; i++) {
    const prevLayer = layers[i - 1];
    const currLayer = layers[i];
    const rowCost: number[] = [];
    const rowPrev: number[] = [];

    for (let j = 0; j < currLayer.length; j++) {
      const curr = currLayer[j];
      let bestC = Infinity;
      let bestP = 0;

      for (let k = 0; k < prevLayer.length; k++) {
        const prev = prevLayer[k];
        // Transition cost: fret jump + string jump (open string jump is cheap!)
        const fretDist =
          curr.fret === 0 || prev.fret === 0 ? 0.4 : Math.abs(curr.fret - prev.fret);
        const stringDist = Math.abs(curr.string - prev.string);
        const trans = fretDist * 1.2 + stringDist * 0.65;
        const total = dpCost[i - 1][k] + curr.cost + trans;
        if (total < bestC) {
          bestC = total;
          bestP = k;
        }
      }
      rowCost.push(bestC);
      rowPrev.push(bestP);
    }

    dpCost.push(rowCost);
    dpPrev.push(rowPrev);
  }

  // Backtrack optimal path
  const chosen: CandidatePos[] = new Array(layers.length);
  const lastCosts = dpCost[dpCost.length - 1];
  let bestLast = 0;
  for (let j = 1; j < lastCosts.length; j++) {
    if (lastCosts[j] < lastCosts[bestLast]) bestLast = j;
  }

  let curIdx = bestLast;
  for (let i = layers.length - 1; i >= 0; i--) {
    chosen[i] = layers[i][curIdx];
    curIdx = dpPrev[i][curIdx];
  }

  // Assign ergonomic left-hand fingers based on local fret window
  let handAnchor = 1;
  return chosen.map((pos, idx) => {
    if (pos.fret > 0) {
      if (pos.fret < handAnchor || pos.fret > handAnchor + 3) {
        handAnchor = Math.max(1, pos.fret - 1);
      }
    }
    const beats = notes[idx].beats;
    return {
      string: pos.string,
      fret: pos.fret,
      finger: guessFingerForFret(pos.fret, handAnchor),
      ...(beats && beats !== 1 ? { beats } : {}),
    };
  });
}

// ---- Standard MIDI File (.mid) Zero-Dependency Binary Parser ----

function readVarLen(bytes: Uint8Array, offset: number): { value: number; next: number } {
  let value = 0;
  let idx = offset;
  for (let i = 0; i < 4 && idx < bytes.length; i++) {
    const b = bytes[idx++];
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) break;
  }
  return { value, next: idx };
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]
  );
}

/** Одноголосная мелодия: из одновременно звучащих нот берём верхнюю */
function toMelody(rawNotes: RawMidiNote[], ticksPerBeat: number): { midi: number; beats: number }[] {
  rawNotes.sort((a, b) => a.startTick - b.startTick || b.midi - a.midi);
  const tolerance = Math.max(1, Math.floor(ticksPerBeat * 0.12));
  const groups: RawMidiNote[] = [];
  for (const n of rawNotes) {
    const last = groups[groups.length - 1];
    if (!last || n.startTick - last.startTick > tolerance) groups.push({ ...n });
    else if (n.midi > last.midi) last.midi = n.midi;
  }
  return groups.slice(0, 160).map((n, i) => {
    const nextTick = groups[i + 1]?.startTick ?? n.startTick + n.durationTicks;
    return { midi: n.midi, beats: quantizeBeats((nextTick - n.startTick) / ticksPerBeat) };
  });
}

/**
 * Parses a Standard MIDI File (.mid / .midi) into selectable guitar tracks
 * with ergonomic tablature fingering.
 */
export function parseMidiBytes(
  bytes: Uint8Array,
  filename = 'song.mid',
  shift: StringShift = 0
): GuitarProParseResult {
  if (
    bytes.length < 14 ||
    bytes[0] !== 0x4d || // M
    bytes[1] !== 0x54 || // T
    bytes[2] !== 0x68 || // h
    bytes[3] !== 0x64    // d
  ) {
    throw new Error('Файл не является корректным MIDI (.mid).');
  }

  const headerLen = readUint32BE(bytes, 4);
  const trackCount = readUint16BE(bytes, 10);
  const division = readUint16BE(bytes, 12);
  const ticksPerBeat = (division & 0x8000) === 0 ? Math.max(1, division) : 480;

  let offset = 8 + headerLen;
  let bpm = 90;
  let globalTitle = filename.replace(/\.(mid|midi)$/i, '');

  const tracks: GuitarProTrackSummary[] = [];

  let tempoTick = Infinity;

  let t = 0;
  while (t < trackCount && offset + 8 <= bytes.length) {
    if (
      bytes[offset] !== 0x4d || // M
      bytes[offset + 1] !== 0x54 || // T
      bytes[offset + 2] !== 0x72 || // r
      bytes[offset + 3] !== 0x6b    // k
    ) {
      // Стандарт MIDI требует пропускать незнакомые блоки
      offset += 8 + readUint32BE(bytes, offset + 4);
      continue;
    }
    const isFirstTrack = t === 0;
    t += 1;
    const chunkLen = readUint32BE(bytes, offset + 4);
    const trackEnd = Math.min(bytes.length, offset + 8 + chunkLen);
    let p = offset + 8;

    let absTick = 0;
    let runningStatus = 0;
    let trackName = '';
    const activeNotes = new Map<string, { startTick: number; midi: number }>();
    // В Format 0 все инструменты лежат в одной дорожке и различаются только каналом
    const notesByChannel = new Map<number, RawMidiNote[]>();
    const addNote = (channel: number, note: RawMidiNote) => {
      const list = notesByChannel.get(channel);
      if (list) list.push(note);
      else notesByChannel.set(channel, [note]);
    };

    while (p < trackEnd) {
      const vl = readVarLen(bytes, p);
      absTick += vl.value;
      p = vl.next;
      if (p >= trackEnd) break;

      let status = bytes[p];
      if (status < 0x80) {
        status = runningStatus;
      } else {
        p += 1;
        if (status < 0xf0) runningStatus = status;
      }

      if (status === 0xff) {
        // Meta event
        if (p >= trackEnd) break;
        const metaType = bytes[p++];
        const lenRes = readVarLen(bytes, p);
        p = lenRes.next;
        const dataEnd = Math.min(trackEnd, p + lenRes.value);

        if (metaType === 0x03) {
          // Track name
          trackName = Buffer.from(bytes.slice(p, dataEnd)).toString('utf8').trim();
          if (isFirstTrack && trackName && globalTitle === filename.replace(/\.(mid|midi)$/i, '')) {
            globalTitle = trackName;
          }
        } else if (metaType === 0x51 && dataEnd - p === 3) {
          // Set Tempo (microseconds per quarter note)
          const usPerBeat = (bytes[p] << 16) | (bytes[p + 1] << 8) | bytes[p + 2];
          // Темп берём с начала песни, а не последнее замедление в конце
          if (usPerBeat > 0 && absTick < tempoTick) {
            tempoTick = absTick;
            bpm = Math.max(40, Math.min(200, Math.round(60_000_000 / usPerBeat)));
          }
        }
        p = dataEnd;
        continue;
      }

      if (status === 0xf0 || status === 0xf7) {
        // SysEx event
        const lenRes = readVarLen(bytes, p);
        p = Math.min(trackEnd, lenRes.next + lenRes.value);
        continue;
      }

      const eventType = status & 0xf0;
      const channel = status & 0x0f;

      if (eventType === 0x90) {
        // Note On
        const note = bytes[p++] ?? 0;
        const velocity = bytes[p++] ?? 0;
        if (channel === 9) continue; // ударные
        const key = `${channel}:${note}`;
        if (velocity > 0) {
          activeNotes.set(key, { startTick: absTick, midi: note });
        } else {
          const started = activeNotes.get(key);
          if (started) {
            addNote(channel, {
              midi: started.midi,
              startTick: started.startTick,
              durationTicks: Math.max(1, absTick - started.startTick),
            });
            activeNotes.delete(key);
          }
        }
      } else if (eventType === 0x80) {
        // Note Off
        const note = bytes[p++] ?? 0;
        p += 1; // velocity
        const key = `${channel}:${note}`;
        const started = activeNotes.get(key);
        if (started) {
          addNote(channel, {
            midi: started.midi,
            startTick: started.startTick,
            durationTicks: Math.max(1, absTick - started.startTick),
          });
          activeNotes.delete(key);
        }
      } else if (eventType === 0xc0 || eventType === 0xd0) {
        p += 1;
      } else {
        p += 2;
      }
    }

    // Close any lingering Note-On events
    for (const [key, started] of activeNotes) {
      addNote(Number(key.split(':')[0]), {
        midi: started.midi,
        startTick: started.startTick,
        durationTicks: ticksPerBeat,
      });
    }

    offset = trackEnd;

    for (const [channel, rawNotes] of [...notesByChannel].sort((x, y) => x[0] - y[0])) {
      const mono = toMelody(rawNotes, ticksPerBeat);
      const steps = midiSequenceToGuitarSteps(mono, shift);
      const maxTick = rawNotes[rawNotes.length - 1].startTick;
      const channelSuffix = notesByChannel.size > 1 ? ` (канал ${channel + 1})` : '';

      tracks.push({
        index: tracks.length,
        name: trackName ? `${trackName}${channelSuffix}` : `Дорожка ${tracks.length + 1}`,
        isPercussion: false,
        stringCount: 6,
        noteCount: steps.length,
        barCount: Math.max(1, Math.ceil((maxTick + 1) / (ticksPerBeat * 4))),
        steps,
      });
    }
  }

  return {
    title: globalTitle || 'MIDI Мелодия',
    artist: 'Импорт MIDI',
    bpm,
    tracks,
  };
}

// ---- Text Notes (Russian & Latin) -> Guitar Tablature Converter ----

const RU_NOTE_PC: Record<string, number> = {
  до: 0, do: 0, ре: 2, re: 2, ми: 4, mi: 4, фа: 5, fa: 5,
  соль: 7, sol: 7, ля: 9, la: 9, си: 11, si: 11, ti: 11,
};
const RU_NOTE_RX = new RegExp(`^(${Object.keys(RU_NOTE_PC).join('|')})([#b])?(\\d)?$`, 'i');

const LATIN_PC: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
  H: 11,
};

/**
 * Parses human-written note text in Russian ("Ми Фа# Соль Ля Си") or Latin ("E4 F#4 G4 A4 B4", "C D E F G")
 * into MIDI note numbers and converts them into optimal guitar tablature.
 */
export function parseTextNotesToTab(
  rawText: string,
  shift: StringShift = 0
): {
  steps: NoteStep[];
  parsedNotes: string[];
} {
  const tokens = rawText
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/[\s-]*бемоль/gi, 'b')
    .replace(/[\s-]*диез/gi, '#')
    .replace(/[,;|/\n\r\t]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const midis: { midi: number; beats: number }[] = [];
  const parsedNotes: string[] = [];
  let lastOctave = 3; // Guitar friendly default octave (E3..E4 sounding)

  for (const raw of tokens) {
    // Support optional duration suffix like "E4:2" or "Ми:0.5"
    const [tokenPart, durPart] = raw.split(':');
    const beats = durPart && Number(durPart) > 0 ? Math.min(4, Number(durPart)) : 1;

    let pc: number | null = null;
    let explicitOctave: number | null = null;

    // 1) Try Latin note pattern: C#4, Bb3, E, G4, F#
    const latMatch = tokenPart.match(/^([A-Ha-h])([#♯b♭])?(\d)?$/);
    if (latMatch) {
      const letter = latMatch[1].toUpperCase();
      pc = LATIN_PC[letter];
      if (latMatch[2] === '#' || latMatch[2] === '♯') pc += 1;
      else if (latMatch[2] === 'b' || latMatch[2] === '♭') pc -= 1;
      if (latMatch[3]) explicitOctave = Number(latMatch[3]);
    } else {
      // 2) Русские названия: До, Фа#, Соль3, Ля-бемоль, Сиb3
      const m = tokenPart.match(RU_NOTE_RX);
      if (m) {
        pc = RU_NOTE_PC[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] ? -1 : 0);
        if (m[3]) explicitOctave = Number(m[3]);
      }
    }

    if (pc === null) continue;
    const oct = explicitOctave !== null ? Math.max(2, Math.min(6, explicitOctave)) : lastOctave;
    lastOctave = oct;

    const midi = (oct + 1) * 12 + pc; // Cb4 = B3, B#3 = C4: без приведения к 0..11
    midis.push({ midi, beats });
    parsedNotes.push(tokenPart);
    if (midis.length >= 160) break;
  }

  const steps = midiSequenceToGuitarSteps(midis, shift);
  return { steps, parsedNotes };
}

// ---- Guitar Tablature -> Standard MIDI File (.mid) Binary Exporter ----

function encodeVarLen(value: number): number[] {
  let v = Math.max(0, Math.floor(value));
  const bytes: number[] = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

/**
 * Exports any array of guitar NoteStep[] to a valid Standard MIDI File (.mid, Format 0)
 * playable in GarageBand, Guitar Pro, MuseScore, VLC, etc.
 */
export function exportStepsToMidiBuffer(
  steps: NoteStep[],
  opts: { title?: string; bpm?: number; semitoneOffset?: StringShift } = {}
): Buffer {
  const bpm = Math.max(30, Math.min(240, Math.round(opts.bpm ?? 90)));
  const shift = opts.semitoneOffset ?? 0;
  const ticksPerBeat = 480;
  const usPerBeat = Math.round(60_000_000 / bpm);

  const trackEvents: number[] = [];

  // Track Name meta event
  const safeTitle = (opts.title || 'GuitarLearn Song').slice(0, 60);
  const titleBytes = Buffer.from(safeTitle, 'utf8');
  trackEvents.push(0x00, 0xff, 0x03, ...encodeVarLen(titleBytes.length), ...titleBytes);

  // Set Tempo meta event
  trackEvents.push(
    0x00,
    0xff,
    0x51,
    0x03,
    (usPerBeat >> 16) & 0xff,
    (usPerBeat >> 8) & 0xff,
    usPerBeat & 0xff
  );

  // Program Change -> Acoustic Guitar (Nylon, GM Program 24)
  trackEvents.push(0x00, 0xc0, 24);

  for (const st of steps) {
    const baseMidi = openMidi(st.string in OPEN_STRING_MIDI ? st.string : 6, shift);
    const midi = Math.max(24, Math.min(108, baseMidi + st.fret));
    const durTicks = Math.max(60, Math.round((st.beats ?? 1) * ticksPerBeat));
    const holdTicks = Math.max(40, Math.round(durTicks * 0.92));
    const gapTicks = Math.max(0, durTicks - holdTicks);

    // Note On (channel 0, velocity 96)
    trackEvents.push(0x00, 0x90, midi, 96);
    // Note Off after holdTicks
    trackEvents.push(...encodeVarLen(holdTicks), 0x80, midi, 0);
    // Rest gap if any (encoded on next delta via harmless velocity=0 or carried)
    if (gapTicks > 0) {
      // Carry gap using a silent meta marker or simply include in holdTicks
      trackEvents.push(...encodeVarLen(gapTicks), 0x80, midi, 0);
    }
  }

  // End of Track meta event
  trackEvents.push(0x00, 0xff, 0x2f, 0x00);

  const header = Buffer.alloc(14);
  header.write('MThd', 0, 'ascii');
  header.writeUInt32BE(6, 4);
  header.writeUInt16BE(0, 8); // Format 0
  header.writeUInt16BE(1, 10); // 1 track
  header.writeUInt16BE(ticksPerBeat, 12);

  const trackHeader = Buffer.alloc(8);
  trackHeader.write('MTrk', 0, 'ascii');
  trackHeader.writeUInt32BE(trackEvents.length, 4);

  return Buffer.concat([header, trackHeader, Buffer.from(trackEvents)]);
}
