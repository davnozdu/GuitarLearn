import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  Play,
  Square,
  Plus,
  Trash2,
  Volume2,
  Sparkles,
  CheckCircle2,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  X,
  Music,
} from 'lucide-react';
import type { ChordSong, UserSettings } from '../../../shared/types';
import {
  CHORD_LIBRARY,
  analyzeChroma,
  transposeChordDef,
  type GuitarChordDef,
} from '../audio/chordEngine';
import { NOTE_NAMES } from '../audio/musicTheory';
import type { PitchFrame } from '../audio/pitchEngine';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import { playFretNote, playSuccessPing } from '../audio/synth';
import { BUILTIN_KARAOKE_SONGS } from '../data/karaokeSongs';
import { ChordBox } from './ChordBox';
import { api } from '../api/client';

interface KaraokeViewProps {
  customChordSongs: ChordSong[];
  frame: PitchFrame;
  connected: boolean;
  settings: UserSettings;
  effectiveOffset: number;
  onConnect: () => void;
  onSongsChanged: () => void;
}

interface ParsedSegment {
  chord?: string;
  chordIndex?: number;
  text: string;
}

interface ParsedLine {
  segments: ParsedSegment[];
}

const CHORD_TOKEN_RX = /^[A-G][#b]?(m|maj7|m7|7|5|sus2|sus4|dim|add9)?$/;

function transposeChordName(name: string, semitones: number): string {
  if (semitones === 0) return name;
  const m = name.match(/^([A-G])([#b]?)(.*)$/);
  if (!m) return name;
  const baseMap: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };
  let pc = baseMap[m[1]] ?? 0;
  if (m[2] === '#') pc += 1;
  else if (m[2] === 'b') pc -= 1;
  const nextPc = ((pc + semitones) % 12 + 12) % 12;
  return `${NOTE_NAMES[nextPc]}${m[3]}`;
}

/**
 * Converts pasted chords-above-lyrics format (e.g. AmDm / Ultimate Guitar) into inline "[Am]word" ChordPro format!
 */
function normalizeChordsOverLyrics(raw: string): string {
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
      const rx = /[A-G][#b]?(?:m|maj7|m7|7|5|sus2|sus4|dim|add9)?/g;
      let m: RegExpExecArray | null;
      while ((m = rx.exec(line)) !== null) {
        matches.push({ chord: m[0], col: m.index });
      }
      // Insert from right to left so column indices remain accurate
      let merged = lyric;
      for (let k = matches.length - 1; k >= 0; k--) {
        const pos = Math.min(merged.length, matches[k].col);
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

function parseChordSongContent(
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

function findChordDefByName(name: string): GuitarChordDef {
  const exact = CHORD_LIBRARY.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (exact) return exact;
  // Fallback simplify (e.g. Am7 -> Am, G7 -> G, F -> Fmaj7)
  if (name === 'F' || name === 'Fm') {
    return CHORD_LIBRARY.find((c) => c.id === 'Fmaj7') ?? CHORD_LIBRARY[0];
  }
  const base = name.replace(/(maj7|m7|7|sus2|sus4|add9)$/, '');
  return (
    CHORD_LIBRARY.find((c) => c.name.toLowerCase() === base.toLowerCase()) ??
    CHORD_LIBRARY[0]
  );
}

export const KaraokeView: React.FC<KaraokeViewProps> = ({
  customChordSongs,
  frame,
  connected,
  settings,
  effectiveOffset,
  onConnect,
  onSongsChanged,
}) => {
  const preset = INSTRUMENT_PRESETS[settings.guitarType];
  const allSongs = useMemo(
    () => [...customChordSongs, ...BUILTIN_KARAOKE_SONGS],
    [customChordSongs]
  );

  const [selectedId, setSelectedId] = useState(allSongs[0]?.id ?? 'k-oi-moroz');
  const song = useMemo(
    () => allSongs.find((s) => s.id === selectedId) ?? allSongs[0],
    [allSongs, selectedId]
  );

  const [transpose, setTranspose] = useState(0);
  const [playMode, setPlayMode] = useState<'auto' | 'mic'>('mic');
  const [running, setRunning] = useState(false);
  const [bpm, setBpm] = useState(song?.bpm ?? 80);
  const [activeChordIdx, setActiveChordIdx] = useState(0);
  const [showAddModal, setShowAddModal] = useState(false);

  // Add-song modal fields
  const [newTitle, setNewTitle] = useState('');
  const [newArtist, setNewArtist] = useState('');
  const [newBpm, setNewBpm] = useState(84);
  const [newStrum, setNewStrum] = useState('Шестёрка (↓ ↓ ↑ ↑ ↓ ↑)');
  const [newContent, setNewContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const holdStartRef = useRef<number | null>(null);
  const cooldownRef = useRef<number>(0);
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;

  useEffect(() => {
    if (song) {
      setBpm(song.bpm);
      setTranspose(0);
      setActiveChordIdx(0);
      setRunning(false);
    }
  }, [song?.id]);

  const parsed = useMemo(
    () => parseChordSongContent(song?.content ?? '', transpose),
    [song?.content, transpose]
  );

  const currentChordEntry = parsed.chordSequence[activeChordIdx] ?? null;
  const nextChordEntry = parsed.chordSequence[activeChordIdx + 1] ?? null;

  const currentChordDef = useMemo(() => {
    const raw = findChordDefByName(currentChordEntry?.chord ?? 'Am');
    return transposeChordDef(raw, effectiveOffset);
  }, [currentChordEntry?.chord, effectiveOffset]);

  const nextChordDef = useMemo(() => {
    if (!nextChordEntry) return null;
    const raw = findChordDefByName(nextChordEntry.chord);
    return transposeChordDef(raw, effectiveOffset);
  }, [nextChordEntry, effectiveOffset]);

  // Auto-scroll timer mode (responds to BPM slider live!)
  useEffect(() => {
    if (!running || playMode !== 'auto' || parsed.chordSequence.length === 0) return;
    let cancelled = false;
    let timer = 0;

    const step = () => {
      if (cancelled) return;
      // 1 chord per 2-beat measure feel (adjustable live with BPM)
      const ms = Math.round((60 / Math.max(35, bpmRef.current)) * 2000);
      timer = window.setTimeout(() => {
        if (cancelled) return;
        setActiveChordIdx((idx) => {
          const next = idx + 1;
          if (next >= parsed.chordSequence.length) {
            setRunning(false);
            return 0;
          }
          return next;
        });
        step();
      }, ms);
    };

    step();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [running, playMode, parsed.chordSequence.length]);

  // Mic-driven smart chord progression mode (advances automatically when you strum the chord!)
  const chromaEval = useMemo(
    () => analyzeChroma(frame.chroma, effectiveOffset),
    [frame.chroma, effectiveOffset]
  );
  const scoreRes = useMemo(
    () => chromaEval.scoreForChord(currentChordDef),
    [chromaEval, currentChordDef]
  );
  const chordMatchedNow =
    running &&
    playMode === 'mic' &&
    frame.active &&
    scoreRes.score >= 0.6 &&
    scoreRes.missingNotes.length === 0;

  useEffect(() => {
    if (!running || playMode !== 'mic' || parsed.chordSequence.length === 0) return;
    const now = frame.timestamp || performance.now();
    if (now < cooldownRef.current) return;

    if (chordMatchedNow) {
      if (holdStartRef.current === null) holdStartRef.current = now;
      if (now - holdStartRef.current >= 150) {
        holdStartRef.current = null;
        cooldownRef.current = now + 520;
        playSuccessPing(settings.referenceVolume * 0.4);
        setActiveChordIdx((idx) =>
          idx + 1 >= parsed.chordSequence.length ? 0 : idx + 1
        );
      }
    } else {
      holdStartRef.current = null;
    }
  }, [
    running,
    playMode,
    frame,
    chordMatchedNow,
    parsed.chordSequence.length,
    settings.referenceVolume,
  ]);

  const strumChordAudio = (def: GuitarChordDef) => {
    def.fingering
      .filter((f) => f.fret >= 0)
      .forEach((f, idx) => {
        window.setTimeout(() => {
          playFretNote(
            f.string,
            f.fret,
            settings.referenceVolume * 0.7,
            preset.synthTimbre,
            effectiveOffset
          );
        }, idx * 32);
      });
  };

  const handleSaveNewSong = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!newTitle.trim() || !newContent.trim()) {
      setFormError('Введите название и текст песни с аккордами.');
      return;
    }
    setSaving(true);
    try {
      const normalized = normalizeChordsOverLyrics(newContent);
      const created = await api.createChordSong({
        title: newTitle.trim(),
        artist: newArtist.trim(),
        bpm: newBpm,
        capo: 0,
        strummingPattern: newStrum.trim() || 'Шестёрка (↓ ↓ ↑ ↑ ↓ ↑)',
        content: normalized,
      });
      setShowAddModal(false);
      setNewTitle('');
      setNewArtist('');
      setNewContent('');
      onSongsChanged();
      setSelectedId(created.id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSong = async (id: string) => {
    await api.deleteChordSong(id);
    onSongsChanged();
    if (selectedId === id) {
      setSelectedId(BUILTIN_KARAOKE_SONGS[0].id);
    }
  };

  if (!song) return null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left Sidebar: Song Picker + Add Custom Song */}
      <aside className="lg:col-span-4 xl:col-span-3 space-y-3">
        <button
          onClick={() => setShowAddModal(true)}
          className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-4 py-3 text-xs font-black text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/20 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Вставить свою песню с аккордами
        </button>

        <div className="space-y-1.5 max-h-[560px] overflow-y-auto pr-1">
          {allSongs.map((item) => {
            const isSel = item.id === song.id;
            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-3 transition flex items-start justify-between gap-2 ${
                  isSel
                    ? 'border-emerald-400/60 bg-emerald-500/15'
                    : 'border-slate-800 bg-slate-900/65 hover:border-slate-700'
                }`}
              >
                <button
                  onClick={() => setSelectedId(item.id)}
                  className="text-left flex-1 min-w-0 cursor-pointer"
                >
                  <div className="text-sm font-bold text-white truncate">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate mt-0.5">
                    {item.artist || 'Моя песня'} • {item.bpm} BPM
                  </div>
                </button>
                {!item.isBuiltin && (
                  <button
                    onClick={() => void handleDeleteSong(item.id)}
                    className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                    title="Удалить"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Karaoke Stage */}
      <section className="lg:col-span-8 xl:col-span-9 space-y-4">
        {/* Top Controls Card */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 mb-1">
                <Music className="w-3 h-3" />
                Караоке с аккордами • Бой: {song.strummingPattern || 'Шестёрка'}
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-white">
                {song.title}{' '}
                {song.artist && (
                  <span className="text-sm font-normal text-slate-400">— {song.artist}</span>
                )}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              {!running ? (
                <button
                  onClick={() => {
                    if (playMode === 'mic' && !connected) onConnect();
                    setRunning(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/20 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Играть и петь
                </button>
              ) : (
                <button
                  onClick={() => setRunning(false)}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-500/20 border border-rose-500/40 px-4 py-2.5 text-sm font-bold text-rose-200 cursor-pointer"
                >
                  <Square className="w-4 h-4 fill-current" />
                  Пауза
                </button>
              )}
            </div>
          </div>

          {/* Mode + Transpose + Speed Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800 text-xs">
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
              <button
                onClick={() => setPlayMode('mic')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                  playMode === 'mic'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                По микрофону (ждёт аккорд)
              </button>
              <button
                onClick={() => setPlayMode('auto')}
                className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                  playMode === 'auto'
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Автопрокрутка ({bpm} BPM)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {playMode === 'auto' && (
                <label className="flex items-center gap-2 text-slate-300">
                  <span>Темп:</span>
                  <input
                    type="range"
                    min={45}
                    max={140}
                    value={bpm}
                    onChange={(e) => setBpm(Number(e.target.value))}
                    className="w-24 accent-sky-400"
                  />
                </label>
              )}

              {/* Transpose Key +/- */}
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-1">
                <span className="text-slate-400">Тональность:</span>
                <button
                  onClick={() => setTranspose((t) => Math.max(-6, t - 1))}
                  className="rounded bg-slate-800 px-1.5 py-0.5 font-bold text-white hover:bg-slate-700 cursor-pointer"
                >
                  −
                </button>
                <span className="font-mono font-bold text-amber-300 w-7 text-center">
                  {transpose > 0 ? `+${transpose}` : transpose}
                </span>
                <button
                  onClick={() => setTranspose((t) => Math.min(6, t + 1))}
                  className="rounded bg-slate-800 px-1.5 py-0.5 font-bold text-white hover:bg-slate-700 cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Karaoke Stage: Lyrics (left) + Live Chord Diagrams (right) */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Big Readable Lyrics + Inline Chords */}
          <div className="xl:col-span-8 rounded-3xl border border-slate-800 bg-slate-950/85 p-5 sm:p-6 space-y-3.5 max-h-[560px] overflow-y-auto">
            {parsed.lines.map((line, lineIdx) => {
              const isBlank =
                line.segments.length === 0 ||
                (line.segments.length === 1 && !line.segments[0].chord && !line.segments[0].text.trim());
              if (isBlank) return <div key={lineIdx} className="h-3" />;

              const lineHasActive = line.segments.some(
                (s) => s.chordIndex === activeChordIdx
              );

              return (
                <div
                  key={lineIdx}
                  className={`rounded-2xl px-3.5 py-2.5 transition ${
                    lineHasActive
                      ? 'bg-emerald-500/12 border border-emerald-500/35'
                      : 'border border-transparent'
                  }`}
                >
                  <div className="flex flex-wrap items-end gap-y-2 leading-relaxed">
                    {line.segments.map((seg, sIdx) => {
                      const isActiveSeg = seg.chordIndex === activeChordIdx;
                      const isPastSeg =
                        seg.chordIndex !== undefined && seg.chordIndex < activeChordIdx;
                      return (
                        <span
                          key={sIdx}
                          className="inline-flex flex-col items-start mr-0.5"
                        >
                          {seg.chord ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (seg.chordIndex !== undefined) {
                                  setActiveChordIdx(seg.chordIndex);
                                }
                                strumChordAudio(
                                  transposeChordDef(
                                    findChordDefByName(seg.chord!),
                                    effectiveOffset
                                  )
                                );
                              }}
                              className={`mb-1 rounded-lg px-2 py-0.5 text-xs font-black transition cursor-pointer ${
                                isActiveSeg
                                  ? 'bg-emerald-400 text-slate-950 scale-110 shadow-md shadow-emerald-400/40'
                                  : isPastSeg
                                    ? 'bg-emerald-950/80 text-emerald-400/80 border border-emerald-700/40'
                                    : 'bg-sky-500/20 text-sky-300 border border-sky-500/35 hover:bg-sky-500/30'
                              }`}
                            >
                              {seg.chord}
                            </button>
                          ) : (
                            <span className="mb-1 h-5" />
                          )}
                          <span
                            className={`text-base sm:text-lg whitespace-pre-wrap ${
                              lineHasActive ? 'text-white font-semibold' : 'text-slate-300'
                            }`}
                          >
                            {seg.text}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Sticky Right Panel: Current ChordBox + Next ChordBox + Manual Prev/Next */}
          <div className="xl:col-span-4 rounded-3xl border border-slate-800 bg-slate-900/80 p-4 space-y-4 sticky top-28">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                Текущий аккорд
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setActiveChordIdx((i) => Math.max(0, i - 1))}
                  className="rounded-lg border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:text-white cursor-pointer"
                  title="Предыдущий аккорд"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() =>
                    setActiveChordIdx((i) =>
                      Math.min(Math.max(0, parsed.chordSequence.length - 1), i + 1)
                    )
                  }
                  className="rounded-lg border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:text-white cursor-pointer"
                  title="Следующий аккорд"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-col items-center gap-2">
              <ChordBox chord={currentChordDef} leftHanded={settings.leftHanded} />
              <button
                onClick={() => strumChordAudio(currentChordDef)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                Послушать {currentChordDef.name}
              </button>

              {playMode === 'mic' && running && (
                <div className="w-full space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">Распознавание аккорда:</span>
                    <span className="font-bold text-emerald-300">
                      {chordMatchedNow ? (
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Чисто!
                        </span>
                      ) : (
                        `${Math.round(scoreRes.score * 100)}%`
                      )}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-75"
                      style={{ width: `${Math.round(scoreRes.score * 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {nextChordDef && (
              <div className="pt-3 border-t border-slate-800 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-sky-300">
                  <ArrowRight className="w-3.5 h-3.5" />
                  Следующий аккорд: {nextChordDef.name}
                </div>
                <div className="flex justify-center opacity-85 scale-90 origin-top">
                  <ChordBox chord={nextChordDef} leftHanded={settings.leftHanded} />
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Modal: Paste Your Own Song with Chords */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-3xl border border-slate-700 bg-slate-900 p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-emerald-400" />
                <h3 className="text-lg font-bold text-white">
                  Добавить свою песню с аккордами
                </h3>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNewSong} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Название песни *"
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={newArtist}
                  onChange={(e) => setNewArtist(e.target.value)}
                  placeholder="Исполнитель (опц.)"
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={newStrum}
                  onChange={(e) => setNewStrum(e.target.value)}
                  placeholder="Рекомендуемый бой (напр. Шестёрка)"
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <label className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-300">
                  <span>Темп:</span>
                  <input
                    type="number"
                    min={40}
                    max={180}
                    value={newBpm}
                    onChange={(e) => setNewBpm(Number(e.target.value))}
                    className="w-16 bg-transparent text-white font-bold focus:outline-none"
                  />
                  <span>BPM</span>
                </label>
              </div>

              <div className="space-y-1">
                <label className="text-slate-300 font-semibold">
                  Текст и аккорды (можно просто скопировать с сайта AmDm / Ultimate Guitar или писать в скобках <code>[Am]Слово</code>):
                </label>
                <textarea
                  rows={9}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder={`[Am]Белый снег, серый [C]лёд,\n[Dm]На растрескавшейся зем[G]ле...\n\nИли просто вставьте текст, где аккорды написаны строкой над словами — я сам их склею!`}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs font-mono text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {formError && <p className="text-rose-400">{formError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-500 px-5 py-2 font-black text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  {saving ? 'Сохраняю...' : 'Сохранить в караоке'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
