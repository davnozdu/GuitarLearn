import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Music2,
  Play,
  Volume2,
  Eye,
  SkipForward,
  CheckCircle2,
  Flame,
  Trophy,
  RotateCcw,
  Compass,
  BookOpenCheck,
  Mic,
} from 'lucide-react';
import type { NoteStep, UserSettings } from '../../../shared/types';
import {
  NOTE_NAMES,
  NOTE_NAMES_RU,
  centsBetweenFrequencies,
  findPositionsForMidi,
  fretToMidi,
  midiToFrequency,
  midiToNoteInfo,
  pickBestPositionForMidi,
} from '../audio/musicTheory';
import type { TuningOffset } from '../audio/musicTheory';
import type { PitchFrame } from '../audio/pitchEngine';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import { getEffectiveTuning } from '../audio/effectiveTuning';
import { hearsNote } from '../audio/noteGate';
import { playFretNote, playSuccessPing } from '../audio/synth';
import { Fretboard } from './Fretboard';
import { SingleNoteStaff } from './StaffNotation';
import { api } from '../api/client';

interface NoteTrainerViewProps {
  frame: PitchFrame;
  connected: boolean;
  settings: UserSettings;
  onConnect: () => void;
  onSessionSaved: () => void;
}

type TrainerMode = 'find' | 'sightread' | 'explore';
type NoteScope = 'open' | 'pos1_nat' | 'frets5_nat' | 'frets7_all' | 'full12';

interface TargetNoteItem {
  string: 1 | 2 | 3 | 4 | 5 | 6;
  fret: number;
  midi: number;
  note: string;
  ruNote: string;
  fullName: string;
}

const ROUND_SIZE = 12;

const SCOPES: { id: NoteScope; label: string; desc: string }[] = [
  { id: 'open', label: 'Открытые струны', desc: '6 нот — база' },
  { id: 'pos1_nat', label: 'Лады 0–3 (без ♯)', desc: '1-я позиция, чисто белые ноты' },
  { id: 'frets5_nat', label: 'Лады 0–5 (без ♯)', desc: 'Основные натуральные ноты' },
  { id: 'frets7_all', label: 'Лады 0–7 (с ♯)', desc: 'Включая диезы' },
  { id: 'full12', label: 'Весь гриф (0–12)', desc: 'Полная карта грифа' },
];

function buildNotePool(
  scope: NoteScope,
  stringFilter: 0 | 1 | 2 | 3 | 4 | 5 | 6,
  semitoneOffset: TuningOffset
): TargetNoteItem[] {
  const strings: (1 | 2 | 3 | 4 | 5 | 6)[] =
    stringFilter === 0 ? [1, 2, 3, 4, 5, 6] : [stringFilter];
  const maxFret =
    scope === 'open'
      ? 0
      : scope === 'pos1_nat'
        ? 3
        : scope === 'frets5_nat'
          ? 5
          : scope === 'frets7_all'
            ? 7
            : 12;
  const allowSharps = scope === 'frets7_all' || scope === 'full12' || scope === 'open';

  const items: TargetNoteItem[] = [];
  for (const s of strings) {
    for (let f = 0; f <= maxFret; f++) {
      const midi = fretToMidi(s, f, semitoneOffset);
      const info = midiToNoteInfo(midi);
      if (!allowSharps && info.note.includes('#')) continue;
      items.push({
        string: s,
        fret: f,
        midi,
        note: info.note,
        ruNote: info.ruNote,
        fullName: info.fullName,
      });
    }
  }
  return items;
}

function pickRandomNote(
  pool: TargetNoteItem[],
  avoidMidi?: number
): TargetNoteItem {
  const filtered =
    pool.length > 1 && avoidMidi !== undefined
      ? pool.filter((p) => p.midi !== avoidMidi)
      : pool;
  return filtered[Math.floor(Math.random() * filtered.length)] ?? pool[0];
}

export const NoteTrainerView: React.FC<NoteTrainerViewProps> = ({
  frame,
  connected,
  settings,
  onConnect,
  onSessionSaved,
}) => {
  const preset = INSTRUMENT_PRESETS[settings.guitarType];
  const tuning = getEffectiveTuning(settings);
  const [mode, setMode] = useState<TrainerMode>('find');
  const [scope, setScope] = useState<NoteScope>('pos1_nat');
  const [stringFilter, setStringFilter] = useState<0 | 1 | 2 | 3 | 4 | 5 | 6>(0);

  // Quiz / Practice state
  const [running, setRunning] = useState(false);
  const [questionIdx, setQuestionIdx] = useState(0);
  const [target, setTarget] = useState<TargetNoteItem | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [justSolved, setJustSolved] = useState(false);
  const [wrongQuizBtn, setWrongQuizBtn] = useState<string | null>(null);
  const [holdProgress, setHoldProgress] = useState(0);
  const [hitFlashKey, setHitFlashKey] = useState(0);
  const [score, setScore] = useState(0);
  const [cleanCount, setCleanCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [finished, setFinished] = useState(false);

  // Explore map state
  const [exploredPos, setExploredPos] = useState<{
    string: 1 | 2 | 3 | 4 | 5 | 6;
    fret: number;
  }>({ string: 3, fret: 0 });

  const holdStartRef = useRef<number | null>(null);
  const cooldownUntilRef = useRef<number>(0);
  const roundStartRef = useRef<number>(0);
  const nextTimerRef = useRef<number | null>(null);
  /** На этот вопрос уже отвечали неверно: чистым он не считается */
  const guessedWrongRef = useRef(false);

  const pool = useMemo(
    () => buildNotePool(scope, stringFilter, tuning),
    [scope, stringFilter, tuning]
  );

  useEffect(() => {
    return () => {
      if (nextTimerRef.current !== null) window.clearTimeout(nextTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (nextTimerRef.current !== null) window.clearTimeout(nextTimerRef.current);
    nextTimerRef.current = null;
    setRunning(false);
    setTarget(null);
    setFinished(false);
    setRevealed(false);
    setJustSolved(false);
  }, [mode, scope, stringFilter, tuning]);

  // Update explored note live when user plucks guitar in Explore mode
  useEffect(() => {
    if (mode !== 'explore' || frame.midi === null) return;
    const pos = pickBestPositionForMidi(
      frame.midi,
      exploredPos,
      preset.fretCount,
      tuning
    );
    if (pos) {
      setExploredPos(pos);
    }
  }, [mode, frame.midi, preset.fretCount, tuning]);

  const startRound = () => {
    if (!connected && mode === 'find') onConnect();
    if (nextTimerRef.current !== null) window.clearTimeout(nextTimerRef.current);
    const first = pickRandomNote(pool);
    guessedWrongRef.current = false;
    roundStartRef.current = performance.now();
    holdStartRef.current = null;
    cooldownUntilRef.current = performance.now() + 350;
    setQuestionIdx(0);
    setTarget(first);
    setRevealed(false);
    setJustSolved(false);
    setWrongQuizBtn(null);
    setHoldProgress(0);
    setScore(0);
    setCleanCount(0);
    setStreak(0);
    setBestStreak(0);
    setFinished(false);
    setRunning(true);
    playFretNote(
      first.string,
      first.fret,
      settings.referenceVolume * 0.75,
      preset.synthTimbre,
      tuning
    );
  };

  const finishRound = useCallback(
    async (finalClean: number, finalScore: number) => {
      setRunning(false);
      setFinished(true);
      const durationSec = Math.max(
        1,
        Math.round((performance.now() - roundStartRef.current) / 1000)
      );
      const accuracy = Math.round((finalClean / ROUND_SIZE) * 100);
      try {
        const modeTitle = mode === 'sightread' ? 'Чтение нот с листа' : 'Тренажёр нот на грифе';
        await api.createSession({
          lessonId: `note-trainer-${mode}-${scope}`,
          lessonTitle: `${modeTitle} (${finalScore}/${ROUND_SIZE})`,
          category: 'basics',
          mode: 'wait',
          bpm: 60,
          durationSec,
          totalNotes: ROUND_SIZE,
          cleanHits: finalClean,
          accuracy,
          avgClarity: 0.93,
          avgCentsOff: 8,
          problemNotes: [],
        });
        onSessionSaved();
      } catch (err) {
        console.error('Failed to save note trainer session:', err);
      }
    },
    [mode, scope, onSessionSaved]
  );

  const advanceNext = useCallback(
    (prevMidi: number, nextClean: number, nextScoreVal: number) => {
      const nextIdx = questionIdx + 1;
      if (nextIdx >= ROUND_SIZE) {
        void finishRound(nextClean, nextScoreVal);
        return;
      }
      const nextTarget = pickRandomNote(pool, prevMidi);
      setQuestionIdx(nextIdx);
      setTarget(nextTarget);
      setRevealed(false);
      setJustSolved(false);
      setWrongQuizBtn(null);
      setHoldProgress(0);
      holdStartRef.current = null;
      cooldownUntilRef.current = performance.now() + 420;
      playFretNote(
        nextTarget.string,
        nextTarget.fret,
        settings.referenceVolume * 0.75,
        preset.synthTimbre,
        tuning
      );
    },
    [questionIdx, pool, settings.referenceVolume, preset.synthTimbre, tuning, finishRound]
  );

  const markSolved = useCallback(() => {
    if (!target || justSolved) return;
    holdStartRef.current = null;
    setHoldProgress(0);
    setJustSolved(true);
    setRevealed(true);
    setHitFlashKey((k) => k + 1);
    playSuccessPing(settings.referenceVolume * 0.6);

    const nextScore = score + 1;
    const helped = revealed || guessedWrongRef.current;
    guessedWrongRef.current = false;
    const nextClean = cleanCount + (helped ? 0 : 1);
    const nextStreak = helped ? 0 : streak + 1;
    setScore(nextScore);
    setCleanCount(nextClean);
    setStreak(nextStreak);
    setBestStreak((b) => Math.max(b, nextStreak));

    const prevMidi = target.midi;
    nextTimerRef.current = window.setTimeout(() => {
      advanceNext(prevMidi, nextClean, nextScore);
    }, 950);
  }, [target, justSolved, settings.referenceVolume, score, cleanCount, revealed, streak, advanceNext]);

  const targetFreq = target ? midiToFrequency(target.midi) : null;
  const centsToTarget = useMemo(() => {
    if (!frame.frequency || !targetFreq) return null;
    return Math.round(centsBetweenFrequencies(frame.frequency, targetFreq));
  }, [frame.frequency, targetFreq]);

  const isMatchedByMic =
    running &&
    mode !== 'explore' &&
    !justSolved &&
    target !== null &&
    hearsNote(frame, target.midi, Math.max(28, settings.toleranceCents), settings.minClarity);

  // Real-time mic evaluation (works in BOTH "find" and "sightread" modes!)
  useEffect(() => {
    if (!running || mode === 'explore' || !target || justSolved) return;
    const now = frame.timestamp || performance.now();
    if (now < cooldownUntilRef.current) return;

    if (isMatchedByMic) {
      if (holdStartRef.current === null) holdStartRef.current = now;
      const held = now - holdStartRef.current;
      const needed = Math.min(180, settings.holdDurationMs);
      setHoldProgress(Math.min(1, held / needed));
      if (held >= needed) {
        markSolved();
      }
    } else {
      holdStartRef.current = null;
      setHoldProgress(0);
    }
  }, [running, mode, target, justSolved, frame, isMatchedByMic, settings.holdDurationMs, markSolved]);

  // Allow solving by clicking the right fret on the virtual fretboard too!
  const handleFretClick = (s: 1 | 2 | 3 | 4 | 5 | 6, fret: number) => {
    if (mode === 'explore') {
      setExploredPos({ string: s, fret });
      return;
    }
    if (!running || !target || justSolved) return;
    const clickedMidi = fretToMidi(s, fret, tuning);
    if (clickedMidi === target.midi) {
      markSolved();
    }
  };

  // Sight-reading quick answer buttons (До..Си)
  const handleGuessNoteName = (noteLetter: string) => {
    if (!running || !target || justSolved) return;
    if (noteLetter === target.note) {
      markSolved();
    } else {
      guessedWrongRef.current = true;
      setWrongQuizBtn(noteLetter);
      setStreak(0);
      window.setTimeout(() => setWrongQuizBtn(null), 500);
    }
  };

  // Explore mode computed values
  const exploredMidi = fretToMidi(exploredPos.string, exploredPos.fret, tuning);
  const exploredInfo = midiToNoteInfo(exploredMidi);
  const samePitchPositions = useMemo(
    () => findPositionsForMidi(exploredMidi, preset.fretCount, tuning),
    [exploredMidi, preset.fretCount, tuning]
  );

  const exploreMarkers: NoteStep[] = useMemo(() => {
    if (mode !== 'explore') return [];
    return samePitchPositions.map((p) => ({
      string: p.string,
      fret: p.fret,
      finger: p.string === exploredPos.string && p.fret === exploredPos.fret ? 1 : 0,
      label: exploredInfo.note,
    }));
  }, [mode, samePitchPositions, exploredPos, exploredInfo.note]);

  const targetStepForBoard: NoteStep | null =
    mode !== 'explore' && target && (revealed || justSolved)
      ? {
          string: target.string,
          fret: target.fret,
          finger: target.fret === 0 ? 0 : (Math.min(4, Math.max(1, target.fret)) as 1 | 2 | 3 | 4),
        }
      : null;

  const detectedPosition = useMemo(() => {
    if (frame.midi === null) return null;
    return pickBestPositionForMidi(
      frame.midi,
      targetStepForBoard,
      preset.fretCount,
      tuning
    );
  }, [frame.midi, targetStepForBoard, preset.fretCount, tuning]);

  const quizNoteButtons =
    scope === 'pos1_nat' || scope === 'frets5_nat'
      ? NOTE_NAMES.filter((n) => !n.includes('#'))
      : [...NOTE_NAMES];

  return (
    <div className="space-y-4">
      {/* Header & Mode Tabs */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 mb-1">
              <Music2 className="w-3.5 h-3.5" />
              Изучение нот и чтение с листа • {preset.shortLabel} ({preset.tuningLabel})
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-white">
              Тренажёр нот на грифе и нотном стане
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Учите расположение нот на грифе и запоминайте их запись в скрипичном ключе — с микрофоном или без него.
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs">
            {(
              [
                ['find', 'Найди на гитаре', Mic],
                ['sightread', 'Чтение с листа', BookOpenCheck],
                ['explore', 'Карта грифа', Compass],
              ] as [TrainerMode, string, React.ComponentType<{ className?: string }>][]
            ).map(([m, label, Icon]) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition cursor-pointer ${
                  mode === m
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Scope & String Filter (in Find / Sightread modes) */}
        {mode !== 'explore' && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/80 text-xs">
            <div className="flex flex-wrap gap-1.5">
              {SCOPES.map((sc) => (
                <button
                  key={sc.id}
                  onClick={() => setScope(sc.id)}
                  className={`rounded-xl border px-3 py-1.5 font-semibold transition cursor-pointer ${
                    scope === sc.id
                      ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                  title={sc.desc}
                >
                  {sc.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400">Струна:</span>
              <select
                value={stringFilter}
                onChange={(e) =>
                  setStringFilter(Number(e.target.value) as 0 | 1 | 2 | 3 | 4 | 5 | 6)
                }
                className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200 font-semibold focus:border-emerald-500 focus:outline-none"
              >
                <option value={0}>Все 6 струн</option>
                {[1, 2, 3, 4, 5, 6].map((s) => (
                  <option key={s} value={s}>
                    Только {s}-я струна
                  </option>
                ))}
              </select>

              {!running && (
                <button
                  onClick={startRound}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/20 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {finished ? 'Новый раунд' : 'Начать (12 нот)'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* MODE: EXPLORE INTERACTIVE MAP */}
      {mode === 'explore' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-5">
            <SingleNoteStaff
              midi={exploredMidi}
              playedMidi={frame.midi}
              showLabel
              matched={frame.midi === exploredMidi}
            />
          </div>

          <div className="md:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs text-slate-400">Выбранная / сыгранная нота</div>
                <div className="text-3xl font-black text-white mt-0.5">
                  {exploredInfo.ruNote}{' '}
                  <span className="text-sky-400 font-mono">({exploredInfo.fullName})</span>
                </div>
              </div>
              <button
                onClick={() =>
                  playFretNote(
                    exploredPos.string,
                    exploredPos.fret,
                    settings.referenceVolume,
                    preset.synthTimbre,
                    tuning
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700 cursor-pointer"
              >
                <Volume2 className="w-4 h-4 text-emerald-400" />
                Послушать
              </button>
            </div>

            <div className="text-xs text-slate-300">
              Эта точная нота (<strong className="text-white">{exploredInfo.fullName}</strong>) находится на грифе в{' '}
              <strong className="text-emerald-300">{samePitchPositions.length}</strong>{' '}
              {samePitchPositions.length === 1 ? 'месте' : 'местах'}:
            </div>

            <div className="flex flex-wrap gap-2">
              {samePitchPositions.map((p) => (
                <button
                  key={`${p.string}-${p.fret}`}
                  onClick={() => {
                    setExploredPos(p);
                    playFretNote(
                      p.string,
                      p.fret,
                      settings.referenceVolume,
                      preset.synthTimbre,
                      tuning
                    );
                  }}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer transition ${
                    p.string === exploredPos.string && p.fret === exploredPos.fret
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  Струна {p.string} • {p.fret === 0 ? 'открытая' : `${p.fret}-й лад`}
                </button>
              ))}
            </div>

            <p className="text-[11px] text-slate-400">
              Кликайте по любому ладу ниже или просто играйте на гитаре — нотный стан и все позиции этой ноты обновятся мгновенно!
            </p>
          </div>
        </div>
      )}

      {/* MODE: FIND NOTE OR SIGHT-READING ROUND */}
      {mode !== 'explore' && running && target && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
          <div className="md:col-span-5">
            <SingleNoteStaff
              midi={target.midi}
              playedMidi={frame.midi}
              showLabel={mode === 'find' || justSolved || revealed}
              matched={justSolved || isMatchedByMic}
            />
          </div>

          <div className="md:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-slate-950 border border-slate-800 px-3 py-1 font-bold text-white">
                  Вопрос {questionIdx + 1} / {ROUND_SIZE}
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 font-bold text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {score}
                </span>
                {streak > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 font-bold text-amber-300">
                    <Flame className="w-3.5 h-3.5" />
                    Серия: {streak}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() =>
                    playFretNote(
                      target.string,
                      target.fret,
                      settings.referenceVolume,
                      preset.synthTimbre,
                      tuning
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/15 px-2.5 py-1 font-semibold text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Звук
                </button>
                <button
                  onClick={() => setRevealed(true)}
                  disabled={revealed}
                  className="inline-flex items-center gap-1 rounded-lg border border-purple-500/35 bg-purple-500/15 px-2.5 py-1 font-semibold text-purple-200 hover:bg-purple-500/25 cursor-pointer disabled:opacity-45"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Подсказка
                </button>
                <button
                  onClick={() => {
                    setStreak(0);
                    advanceNext(target.midi, cleanCount, score);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 font-semibold text-slate-300 hover:bg-slate-700 cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  Дальше
                </button>
              </div>
            </div>

            {mode === 'find' ? (
              <div className="space-y-2">
                <div className="text-2xl sm:text-3xl font-black text-white">
                  Сыграйте ноту:{' '}
                  <span className="text-emerald-400">
                    {target.ruNote} ({target.fullName})
                  </span>
                </div>
                <p className="text-xs text-slate-300">
                  {justSolved
                    ? `✓ Отлично! Струна ${target.string}, ${target.fret === 0 ? 'открытая' : `${target.fret}-й лад`}.`
                    : frame.midi !== null && frame.midi !== target.midi
                      ? frame.midi < target.midi
                        ? `Сейчас звучит ${frame.noteName} — нужно ВЫШЕ ↑`
                        : `Сейчас звучит ${frame.noteName} — нужно НИЖЕ ↓`
                      : stringFilter > 0
                        ? `Ищите на ${stringFilter}-й струне (сыграйте на гитаре или кликните лад на грифе).`
                        : 'Найдите и сыграйте эту ноту на своей гитаре (или кликните нужный лад на грифе ниже).'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-sm font-bold text-white">
                  Какая нота на нотном стане? Назовите её кнопкой или сразу сыграйте на гитаре:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {quizNoteButtons.map((n) => (
                    <button
                      key={n}
                      onClick={() => handleGuessNoteName(n)}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                        justSolved && n === target.note
                          ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                          : wrongQuizBtn === n
                            ? 'border-rose-400 bg-rose-500/25 text-rose-200'
                            : 'border-slate-700 bg-slate-950 text-slate-100 hover:border-sky-400'
                      }`}
                    >
                      {NOTE_NAMES_RU[n]} <span className="opacity-70">({n})</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Round Finished Card */}
      {mode !== 'explore' && finished && (
        <div className="rounded-3xl border border-emerald-500/40 bg-emerald-950/30 p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-emerald-300 font-black text-xl">
              <Trophy className="w-6 h-6 text-amber-400" />
              Раунд тренажёра нот завершён!
            </div>
            <p className="text-sm text-slate-300 mt-1">
              Без подсказки: <strong>{cleanCount} из {ROUND_SIZE}</strong> • Всего угадано:{' '}
              <strong>{score}</strong> • Лучшая серия: <strong>{bestStreak}</strong>
            </p>
          </div>
          <button
            onClick={startRound}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-emerald-400 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Повторить раунд
          </button>
        </div>
      )}

      {/* Interactive Fretboard (always shows full note map in Explore mode, or follows user setting in quiz modes!) */}
      <Fretboard
        fretCount={preset.fretCount}
        targetStep={targetStepForBoard}
        extraMarkers={exploreMarkers}
        detectedPosition={detectedPosition}
        detectedNoteName={frame.noteName}
        centsToTarget={revealed || justSolved ? centsToTarget : null}
        isMatched={justSolved || isMatchedByMic}
        isBuzzing={frame.buzzing}
        holdProgress={holdProgress}
        signalRms={frame.rms}
        hitFlashKey={hitFlashKey}
        leftHanded={settings.leftHanded}
        showNoteNames={settings.showNoteNames}
        showAllNotes={mode === 'explore' ? true : settings.showFretboardNotes}
        onFretClick={handleFretClick}
        previewVolume={settings.referenceVolume}
        synthTimbre={preset.synthTimbre}
        semitoneOffset={tuning}
      />
    </div>
  );
};
