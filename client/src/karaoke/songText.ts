import { CHORD_NAME_SOURCE, parseChordName } from '../audio/chordShapes';
import { NOTE_NAMES } from '../audio/musicTheory';

export interface ParsedSegment {
  chord?: string;
  chordIndex?: number;
  text: string;
}

export interface ParsedLine {
  segments: ParsedSegment[];
}

const CHORD_TOKEN_RX = new RegExp(`^${CHORD_NAME_SOURCE}$`);

function transposeRoot(name: string, semitones: number): string {
  const parsed = parseChordName(name);
  if (!parsed) return name;
  return `${NOTE_NAMES[(((parsed.rootPc + semitones) % 12) + 12) % 12]}${parsed.suffix}`;
}

export function transposeChordName(name: string, semitones: number): string {
  if (semitones === 0) return name;
  const [chord, bass] = name.split('/');
  return [chord, bass].filter(Boolean).map((part) => transposeRoot(part, semitones)).join('/');
}

/**
 * Converts pasted chords-above-lyrics format (e.g. AmDm / Ultimate Guitar) into inline "[Am]word" ChordPro format!
 */
export function normalizeChordsOverLyrics(raw: string): string {
  const lines = raw.replace(/\r/g, '').split('\n');
  const out: string[] = [];

  const isChordLine = (line: string): boolean => {
    const tokens = line.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return false;
    const valid = tokens.filter((t) => CHORD_TOKEN_RX.test(t)).length;
    return valid / tokens.length >= 0.75;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.includes('[') && isChordLine(line) && i + 1 < lines.length && lines[i + 1].trim() && !isChordLine(lines[i + 1])) {
      const lyric = lines[i + 1];
      const matches: { chord: string; col: number }[] = [];
      const rx = /\S+/g;
      let m: RegExpExecArray | null;
      while ((m = rx.exec(line)) !== null) {
        if (CHORD_TOKEN_RX.test(m[0])) matches.push({ chord: m[0], col: m.index });
      }
      // Insert from right to left so column indices remain accurate
      let merged = lyric;
      for (let k = matches.length - 1; k >= 0; k--) {
        const pos = Math.min(lyric.length, matches[k].col);
        merged = `${merged.slice(0, pos)}[${matches[k].chord}]${merged.slice(pos)}`;
      }
      out.push(merged);
      i += 1;
    } else {
      out.push(line);
    }
  }
  return out.join('\n');
}

export function parseChordSongContent(
  content: string,
  transposeSemitones: number
): { lines: ParsedLine[]; chordSequence: { chord: string; lineIdx: number }[] } {
  const rawLines = content.replace(/\r/g, '').split('\n');
  const lines: ParsedLine[] = [];
  const chordSequence: { chord: string; lineIdx: number }[] = [];

  rawLines.forEach((raw, lineIdx) => {
    const segments: ParsedSegment[] = [];
    const rx = /\[([^\]]+)\]/g;
    let lastIdx = 0;
    let m: RegExpExecArray | null;
    let pendingChord: string | undefined;

    while ((m = rx.exec(raw)) !== null) {
      const textBefore = raw.slice(lastIdx, m.index);
      if (textBefore || pendingChord) {
        let chordIdx: number | undefined;
        if (pendingChord) {
          chordIdx = chordSequence.length;
          chordSequence.push({ chord: pendingChord, lineIdx });
        }
        segments.push({ chord: pendingChord, chordIndex: chordIdx, text: textBefore });
      }
      pendingChord = transposeChordName(m[1].trim(), transposeSemitones);
      lastIdx = m.index + m[0].length;
    }

    const tail = raw.slice(lastIdx);
    if (tail || pendingChord) {
      let chordIdx: number | undefined;
      if (pendingChord) {
        chordIdx = chordSequence.length;
        chordSequence.push({ chord: pendingChord, lineIdx });
      }
      segments.push({ chord: pendingChord, chordIndex: chordIdx, text: tail });
    }

    lines.push({ segments });
  });

  return { lines, chordSequence };
}
