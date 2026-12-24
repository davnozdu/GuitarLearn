import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildChordDef } from '../audio/chordShapes';
import { fretToMidi } from '../audio/musicTheory';
import { normalizeChordsOverLyrics, parseChordSongContent, transposeChordName } from './songText';

test('аккорды над строкой: Am7, Cmaj7 и F#m не обрезаются', () => {
  const out = normalizeChordsOverLyrics('Am7   Cmaj7 F#m\nБелый снег, серый лёд');
  assert.deepEqual(out.match(/\[[^\]]+\]/g), ['[Am7]', '[Cmaj7]', '[F#m]']);
  assert.equal(out.replace(/\[[^\]]+\]/g, ''), 'Белый снег, серый лёд');
});

test('если аккорды правее конца строки, их порядок сохраняется', () => {
  const out = normalizeChordsOverLyrics('C    G    Am\nДа');
  assert.deepEqual(parseChordSongContent(out, 0).chordSequence.map((c) => c.chord), ['C', 'G', 'Am']);
});

test('транспонирование, включая H и бас через слеш', () => {
  assert.equal(transposeChordName('Am7', 2), 'Bm7');
  assert.equal(transposeChordName('H7', 1), 'C7');
  assert.equal(transposeChordName('C/G', 2), 'D/A');
});

test('построенные аппликатуры содержат ровно ноты аккорда', () => {
  for (const root of ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']) {
    for (const suffix of ['', 'm', '7', 'm7', 'maj7', 'sus2', 'sus4', '5', 'dim']) {
      const def = buildChordDef(root + suffix);
      assert.ok(def, root + suffix);
      const pcs = new Set(def.fingering.filter((f) => f.fret >= 0).map((f) => fretToMidi(f.string, f.fret) % 12));
      assert.deepEqual([...pcs].sort(), [...def.pitchClasses].sort(), root + suffix);
      assert.equal(new Set(def.fingering.map((f) => f.string)).size, 6);
    }
  }
  for (const n of ['Cadd9', 'Gadd9']) {
    const def = buildChordDef(n)!;
    const pcs = new Set(def.fingering.filter((f) => f.fret >= 0).map((f) => fretToMidi(f.string, f.fret) % 12));
    assert.deepEqual([...pcs].sort(), [...def.pitchClasses].sort(), n);
  }
});
