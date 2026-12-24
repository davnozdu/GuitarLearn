import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SETTINGS } from '../../../shared/types';
import { CHORD_LIBRARY, analyzeChroma, findChordDef, transposeChordDef } from './chordEngine';
import { getEffectiveTuning } from './effectiveTuning';
import { findPositionsForMidi, fretToMidi, getStringsForOffset } from './musicTheory';

const strings = [1, 2, 3, 4, 5, 6] as const;

test('уроки и тюнер используют один и тот же строй при любых настройках', () => {
  for (const guitarType of ['classical', 'guitalele'] as const) {
    for (const capoFret of [0, 3]) {
      for (const tuningPreset of ['standard', 'drop_d', 'eb_standard', 'open_g'] as const) {
        const settings = { ...DEFAULT_SETTINGS, guitarType, capoFret, tuningPreset };
        const tuning = getEffectiveTuning(settings);
        const tuner = getStringsForOffset((guitarType === 'guitalele' ? 5 : 0) + capoFret, tuningPreset);
        for (const s of strings) {
          assert.equal(fretToMidi(s, 0, tuning), tuner.find((x) => x.stringNumber === s)!.midi);
          assert.ok(
            findPositionsForMidi(fretToMidi(s, 4, tuning), 12, tuning).some((p) => p.string === s && p.fret === 4)
          );
        }
        assert.equal(getEffectiveTuning({ ...settings }), tuning, 'ссылка должна быть стабильной');
      }
    }
  }
});

test('аккорд в Drop D оценивается по реально звучащим нотам', () => {
  const tuning = getEffectiveTuning({ ...DEFAULT_SETTINGS, tuningPreset: 'drop_d' });
  const em = transposeChordDef(CHORD_LIBRARY.find((c) => c.id === 'Em')!, tuning);
  assert.ok(em.pitchClasses.includes(2), '6-я струна звучит как D');
});

test('у каждого аккорда библиотеки ноты совпадают с аппликатурой', () => {
  for (const c of CHORD_LIBRARY) {
    const sounding = new Set(c.fingering.filter((f) => f.fret >= 0).map((f) => fretToMidi(f.string, f.fret) % 12));
    assert.deepEqual([...sounding].sort(), [...new Set(c.pitchClasses)].sort(), c.id);
  }
});

test('популярные аккорды караоке находятся точно, а не подменяются', () => {
  for (const [name, pcs] of [
    ['Bm', [11, 2, 6]], ['B7', [11, 3, 6, 9]], ['F#m', [6, 9, 1]], ['Fm', [5, 8, 0]],
    ['F', [5, 9, 0]], ['Bb', [10, 2, 5]], ['A7', [9, 1, 4, 7]], ['D7', [2, 6, 9, 0]],
    ['G7', [7, 11, 2, 5]], ['Gm', [7, 10, 2]], ['H7', [11, 3, 6, 9]], ['Am/C', [9, 0, 4]],
  ] as [string, number[]][]) {
    const def = findChordDef(name);
    assert.ok(def, name);
    assert.deepEqual([...def!.pitchClasses].sort(), [...pcs].sort(), name);
  }
  assert.equal(findChordDef('Cmaj13#11'), null);
});

test('идеальная хромаграмма аккорда распознаётся как он сам', () => {
  const am = CHORD_LIBRARY.find((c) => c.id === 'Am')!;
  const chroma = Array.from({ length: 12 }, (_, pc) => (am.pitchClasses.includes(pc) ? 1 : 0));
  assert.equal(analyzeChroma(chroma).detectedChord, 'Am');
});
