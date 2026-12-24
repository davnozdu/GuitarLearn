import * as alphaTab from '@coderline/alphatab';
import type {
  GuitarProParseResult,
  GuitarProTrackSummary,
  NoteStep,
} from '../../shared/types.js';
import { quantizeBeats } from './midiConverter.js';

const TICKS_PER_QUARTER = 960; // alphaTab

function inferFinger(fret: number, minWindowFret: number): 0 | 1 | 2 | 3 | 4 {
  if (fret <= 0) return 0;
  const rel = fret - Math.max(1, minWindowFret) + 1;
  if (rel <= 1) return 1;
  if (rel === 2) return 2;
  if (rel === 3) return 3;
  return 4;
}

export function parseGuitarProBytes(
  bytes: Uint8Array,
  filename = 'song.gp5'
): GuitarProParseResult {
  const settings = new alphaTab.Settings();
  let score: alphaTab.model.Score;

  if (filename.toLowerCase().endsWith('.tex') || filename.toLowerCase().endsWith('.atex')) {
    const imp = new alphaTab.importer.AlphaTexImporter();
    imp.initFromString(new TextDecoder().decode(bytes), settings);
    score = imp.readScore();
  } else {
    score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
  }

  const bpm = Math.max(40, Math.min(220, Math.round(score.tempo || 90)));
  const tracks: GuitarProTrackSummary[] = [];

  score.tracks.forEach((track, trackIdx) => {
    const isPercussion = Boolean(track.playbackInfo?.program === 0 && track.staves.every((st) => st.isPercussion));
    const primaryStaff = track.staves[0];
    if (!primaryStaff || primaryStaff.isPercussion || isPercussion) {
      return;
    }

    const stringCount = primaryStaff.tuning?.length || 6;
    if (stringCount < 4 || stringCount > 8) return;

    const rawNotes: { string: 1 | 2 | 3 | 4 | 5 | 6; fret: number; barIndex: number; chordSize: number; ticks: number }[] = [];

    primaryStaff.bars.forEach((bar, barIndex) => {
      const voice = bar.voices[0];
      if (!voice) return;

      voice.beats.forEach((beat) => {
        // Паузы, лиги и пропущенные доли продлевают предыдущую ноту, чтобы ритм не сбивался
        const extendPrevious = () => {
          if (rawNotes.length > 0) rawNotes[rawNotes.length - 1].ticks += beat.playbackDuration;
        };
        if (beat.isRest || !beat.notes || beat.notes.length === 0) {
          extendPrevious();
          return;
        }

        // Filter valid fretted, non-tied, non-dead notes
        const playable = beat.notes.filter(
          (n) => !n.isTieDestination && !n.isDead && n.fret >= 0 && n.fret <= 20
        );
        if (playable.length === 0) {
          extendPrevious();
          return;
        }

        // Pick the highest-pitched (melody) note of the beat for single-note trainer
        const chosen = playable.reduce((best, curr) =>
          curr.realValue > best.realValue ? curr : best
        );

        // AlphaTab string numbering is inverted: 1 = lowest pitch (6th string), 6 = highest pitch (1st string)
        const standardStr = stringCount + 1 - chosen.string;
        if (standardStr < 1 || standardStr > 6) {
          extendPrevious();
          return;
        }

        rawNotes.push({
          string: standardStr as 1 | 2 | 3 | 4 | 5 | 6,
          fret: chosen.fret,
          barIndex,
          chordSize: playable.length,
          ticks: beat.playbackDuration,
        });
      });
    });

    if (rawNotes.length === 0) return;

    // Limit to first 320 notes so trainer stays responsive even for huge 10-minute tabs
    const limited = rawNotes.slice(0, 320);

    // Compute rolling hand-position window (every 8 notes) for smart finger hints
    const steps: NoteStep[] = limited.map((item, idx) => {
      const slice = limited
        .slice(Math.max(0, idx - 3), Math.min(limited.length, idx + 5))
        .filter((x) => x.fret > 0);
      const minFret =
        slice.length > 0 ? Math.min(...slice.map((x) => x.fret)) : 1;

      const labelParts: string[] = [];
      if (idx === 0 || limited[idx - 1].barIndex !== item.barIndex) {
        labelParts.push(`Такт ${item.barIndex + 1}`);
      }
      if (item.chordSize > 1) {
        labelParts.push(`акк. (${item.chordSize})`);
      }

      const beats = quantizeBeats(item.ticks / TICKS_PER_QUARTER);
      return {
        string: item.string,
        fret: item.fret,
        finger: inferFinger(item.fret, minFret),
        ...(beats !== 1 ? { beats } : {}),
        ...(labelParts.length > 0 ? { label: labelParts.join(' • ') } : {}),
      };
    });

    tracks.push({
      index: trackIdx,
      name: track.name?.trim() || `Дорожка ${trackIdx + 1}`,
      isPercussion: false,
      stringCount,
      noteCount: steps.length,
      barCount: primaryStaff.bars.length,
      steps,
    });
  });

  return {
    title: score.title?.trim() || filename.replace(/\.[^.]+$/, ''),
    artist: score.artist?.trim() || '',
    bpm,
    tracks,
  };
}
