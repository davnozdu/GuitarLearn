import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ear,
  Volume2,
  Eye,
  Play,
  RotateCcw,
  SkipForward,
  CheckCircle2,
  ArrowUp,
  ArrowDown,
  Flame,
  Trophy,
} from 'lucide-react';
import type { NoteStep, UserSettings } from '../../../shared/types';
import {
  centsBetweenFrequencies,
  fretToMidi,
  fretToNoteName,
  midiToFrequency,
  midiToNoteInfo,
  pickBestPositionForMidi,
} from '../audio/musicTheory';
import type { TuningOffset } from '../audio/musicTheory';
import type { PitchFrame } from '../audio/pitchEngine';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import { getEffectiveTuning } from '../audio/effectiveTuning';
import { playFretNote, playSuccessPing } from '../audio/synth';
import { Fretboard } from './Fretboard';
import { api } from '../api/client';

interface EarTrainingViewProps {
  frame: PitchFrame;
  connected: boolean;
  settings: UserSettings;
  onConnect: () => void;
  onSessionSaved: () => void;
}

type EarTier = 'open' | 'first-pos' | 'extended';

interface MysteryTarget {
  string: 1 | 2 | 3 | 4 | 5 | 6;
  fret: number;
  midi: number;
}

const ROUND_SIZE = 10;

const TIERS: { id: EarTier; label: string; desc: string }[] = [
  {
    id: 'open',
    label: 'Открытые струны',
    desc: '6 открытых струн вашей гитары — отличный старт для слуха',
  },
  {
    id: 'first-pos',
    label: '1-я позиция (лады 0–3)',
    desc: 'Основные ноты на первых 3 ладах всех струн',
  },
  {
    id: 'extended',
    label: 'Весь гриф (лады 0–7)',
    desc: 'Продвинутая тренировка: поиск нот по всему грифу на слух',
  },
];

function buildCandidatePool(tier: EarTier, semitoneOffset: TuningOffset): MysteryTarget[] {
  const pool: MysteryTarget[] = [];
  const strings: (1 | 2 | 3 | 4 | 5 | 6)[] = [1, 2, 3, 4, 5, 6];

  if (tier === 'open') {
    for (const s of strings) {
      pool.push({ string: s, fret: 0, midi: fretToMidi(s, 0, semitoneOffset) });
    }
    return pool;
  }

  const maxFret = tier === 'first-pos' ? 3 : 7;
  const seenMidi = new Set<number>();
  for (const s of strings) {
    for (let f = 0; f <= maxFret; f++) {
      const midi = fretToMidi(s, f, semitoneOffset);
      // Avoid duplicate identical pitches in the pool so every round feels varied
      if (!seenMidi.has(midi)) {
        seenMidi.add(midi);
        pool.push({ string: s, fret: f, midi });
      }
    }
  }
  return pool;
}

function pickRandomTarget(
  pool: MysteryTarget[],
  avoidMidi?: number
): MysteryTarget {
  const filtered =
    pool.length > 1 && avoidMidi !== undefined
      ? pool.filter((item) => item.midi !== avoidMidi)
      : pool;
  return filtered[Math.floor(Math.random() * filtered.length)];
}

export const EarTrainingView: React.FC<EarTrainingViewProps> = ({
  frame,
  connected,
  settings,
  onConnect,
  onSessionSaved,
}) => {
  const preset = INSTRUMENT_PRESETS[settings.guitarType];
  const tuning = getEffectiveTuning(settings);
  const [tier, setTier] = useState<EarTier>('open');
  const [running, setRunning] = useState(false);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [target, setTarget] = useState<MysteryTarget | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [justSolved, setJustSolved] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);
  const [hitFlashKey, setHitFlashKey] = useState(0);

  const [score, setScore] = useState(0);
  const [cleanEarCount, setCleanEarCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [roundFinished, setRoundFinished] = useState(false);

  const holdStartRef = useRef<number | null>(null);
  const cooldownUntilRef = useRef<number>(0);
  const roundStartRef = useRef<number>(0);
  const nextTimerRef = useRef<number | null>(null);

  const pool = useMemo(
    () => buildCandidatePool(tier, tuning),
    [tier, tuning]
  );

  useEffect(() => {
    return () => {
      if (nextTimerRef.current !== null) {
        window.clearTimeout(nextTimerRef.current);
      }
    };
  }, []);

  // Reset if instrument or tier changes
  useEffect(() => {
    if (nextTimerRef.current !== null) window.clearTimeout(nextTimerRef.current);
    nextTimerRef.current = null;
    setRunning(false);
    setTarget(null);
    setRoundFinished(false);
    setRevealed(false);
    setJustSolved(false);
  }, [tier, tuning]);

  const playTargetSound = useCallback(
    (t: MysteryTarget | null) => {
      if (!t) return;
      playFretNote(
        t.string,
        t.fret,
        settings.referenceVolume,
        preset.synthTimbre,
        tuning
      );
    },
    [settings.referenceVolume, preset.synthTimbre, tuning]
  );

  const startRound = () => {
    if (!connected) onConnect();
    if (nextTimerRef.current !== null) {
      window.clearTimeout(nextTimerRef.current);
    }
    const first = pickRandomTarget(pool);
    roundStartRef.current = performance.now();
    holdStartRef.current = null;
    cooldownUntilRef.current = performance.now() + 450;
    setScore(0);
    setCleanEarCount(0);
    setStreak(0);
    setBestStreak(0);
    setQuestionIndex(0);
    setTarget(first);
    setRevealed(false);
    setJustSolved(false);
    setHoldProgress(0);
    setRoundFinished(false);
    setRunning(true);
    playTargetSound(first);
  };

  const finishRound = useCallback(
    async (finalClean: number, finalScore: number) => {
      setRunning(false);
      setRoundFinished(true);
      const durationSec = Math.max(
        1,
        Math.round((performance.now() - roundStartRef.current) / 1000)
      );
      const accuracy = Math.round((finalClean / ROUND_SIZE) * 100);
      try {
        const tierLabel = TIERS.find((t) => t.id === tier)?.label ?? tier;
        await api.createSession({
          lessonId: `ear-training-${tier}`,
          lessonTitle: `Тренировка слуха: ${tierLabel} (${finalScore}/${ROUND_SIZE})`,
          category: 'basics',
          mode: 'wait',
          bpm: 60,
          durationSec,
          totalNotes: ROUND_SIZE,
          cleanHits: finalClean,
          accuracy,
          avgClarity: 0.92,
          avgCentsOff: 8,
          problemNotes: [],
        });
        onSessionSaved();
      } catch (err) {
        console.error('Failed to save ear training session:', err);
      }
    },
    [tier, onSessionSaved]
  );

  const advanceNext = useCallback(
    (prevMidi: number, nextCleanCount: number, nextScoreVal: number) => {
      const nextIdx = questionIndex + 1;
      if (nextIdx >= ROUND_SIZE) {
        void finishRound(nextCleanCount, nextScoreVal);
        return;
      }
      const nextTarget = pickRandomTarget(pool, prevMidi);
      setQuestionIndex(nextIdx);
      setTarget(nextTarget);
      setRevealed(false);
      setJustSolved(false);
      setHoldProgress(0);
      holdStartRef.current = null;
      cooldownUntilRef.current = performance.now() + 500;
      playTargetSound(nextTarget);
    },
    [questionIndex, pool, playTargetSound, finishRound]
  );

  const targetFreq = target ? midiToFrequency(target.midi) : null;

  const centsToTarget = useMemo(() => {
    if (!frame.frequency || !targetFreq) return null;
    return Math.round(centsBetweenFrequencies(frame.frequency, targetFreq));
  }, [frame.frequency, targetFreq]);

  const isMatchedNow =
    running &&
    !justSolved &&
    target !== null &&
    centsToTarget !== null &&
    Math.abs(centsToTarget) <= Math.max(25, settings.toleranceCents) &&
    frame.clarity >= settings.minClarity;

  // Real-time pitch detection loop
  useEffect(() => {
    if (!running || !target || justSolved || !targetFreq) return;
    const now = frame.timestamp || performance.now();
    if (now < cooldownUntilRef.current) return;

    if (isMatchedNow) {
      if (holdStartRef.current === null) holdStartRef.current = now;
      const heldMs = now - holdStartRef.current;
      const needed = Math.min(200, settings.holdDurationMs);
      setHoldProgress(Math.min(1, heldMs / needed));

      if (heldMs >= needed) {
        holdStartRef.current = null;
        setHoldProgress(0);
        setJustSolved(true);
        setRevealed(true);
        setHitFlashKey((k) => k + 1);
        playSuccessPing(settings.referenceVolume * 0.65);

        const nextScore = score + 1;
        const nextClean = cleanEarCount + (revealed ? 0 : 1);
        const nextStreak = revealed ? 0 : streak + 1;
        setScore(nextScore);
        setCleanEarCount(nextClean);
        setStreak(nextStreak);
        setBestStreak((b) => Math.max(b, nextStreak));

        const solvedMidi = target.midi;
        nextTimerRef.current = window.setTimeout(() => {
          advanceNext(solvedMidi, nextClean, nextScore);
        }, 1150);
      }
    } else {
      holdStartRef.current = null;
      setHoldProgress(0);
    }
  }, [
    running,
    target,
    justSolved,
    targetFreq,
    frame,
    isMatchedNow,
    settings.holdDurationMs,
    settings.referenceVolume,
    score,
    cleanEarCount,
    revealed,
    streak,
    advanceNext,
  ]);

  const targetStepForBoard: NoteStep | null =
    target && (revealed || justSolved)
      ? { string: target.string, fret: target.fret, finger: target.fret === 0 ? 0 : (Math.min(4, Math.max(1, target.fret)) as 1 | 2 | 3 | 4) }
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

  // Directional warmer/colder pitch cue
  const directionHint = useMemo(() => {
    if (!running || !target) return null;
    if (justSolved) {
      const info = midiToNoteInfo(target.midi);
      return {
        tone: 'good' as const,
        icon: 'check' as const,
        title: `✓ Угадал! Это ${info.fullName} (${info.ruNote}${info.octave})`,
        sub: `Струна ${target.string}, ${target.fret === 0 ? 'открытая' : `${target.fret}-й лад`}`,
      };
    }
    if (frame.midi === null) {
      return {
        tone: 'idle' as const,
        icon: 'ear' as const,
        title: 'Послушайте ноту и найдите её на своей гитаре',
        sub: 'Дёргайте струны — я подскажу, выше или ниже нужно искать.',
      };
    }
    const diff = target.midi - frame.midi;
    if (diff === 0) {
      return {
        tone: 'good' as const,
        icon: 'check' as const,
        title: 'Точно в ноту! Удерживайте секунду...',
        sub: `Звучит ${frame.noteName ?? ''}`,
      };
    }
    if (diff > 0) {
      return {
        tone: diff <= 2 ? ('close' as const) : ('warn' as const),
        icon: 'up' as const,
        title:
          diff <= 2
            ? `Очень близко! Нужно чуть ВЫШЕ (+${diff} ${diff === 1 ? 'лад' : 'лада'}) ↑`
            : `Сыграна ${frame.noteName} — ищи ВЫШЕ по звуку ↑`,
        sub: 'Поднимайтесь к более тонким струнам или сдвигайтесь правее по ладам.',
      };
    }
    const abs = Math.abs(diff);
    return {
      tone: abs <= 2 ? ('close' as const) : ('warn' as const),
      icon: 'down' as const,
      title:
        abs <= 2
          ? `Очень близко! Нужно чуть НИЖЕ (−${abs} ${abs === 1 ? 'лад' : 'лада'}) ↓`
          : `Сыграна ${frame.noteName} — ищи НИЖЕ по звуку ↓`,
      sub: 'Спускайтесь к более толстым струнам или сдвигайтесь левее к верхнему порожку.',
    };
  }, [running, target, justSolved, frame.midi, frame.noteName]);

  return (
    <div className="space-y-5">
      {/* Header & Difficulty Selector */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-bold text-sky-300 mb-1.5">
              <Ear className="w-3.5 h-3.5" />
              Развитие музыкального слуха • {preset.shortLabel} ({preset.tuningLabel})
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-white">
              Тренажёр слуха: найди ноту на грифе
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Тренажёр проигрывает загаданную ноту, не показывая лад. Сыграйте её на своей гитаре — подсказки «Выше ↑ / Ниже ↓» помогут точно попасть!
            </p>
          </div>

          <div className="flex items-center gap-2">
            {!running ? (
              <button
                onClick={startRound}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/20 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                {roundFinished ? 'Новый раунд' : 'Начать раунд (10 нот)'}
              </button>
            ) : (
              <button
                onClick={() => playTargetSound(target)}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-400 shadow-lg shadow-sky-500/20 cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
                Повторить звук
              </button>
            )}
          </div>
        </div>

        {/* Tier cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {TIERS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTier(t.id)}
              className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                tier === t.id
                  ? 'border-emerald-400/60 bg-emerald-500/15'
                  : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
              }`}
            >
              <div className="text-xs font-bold text-white">{t.label}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{t.desc}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Live Round HUD */}
      {running && target && directionHint && (
        <div className="rounded-3xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-slate-950 border border-slate-800 px-3 py-1 font-bold text-white">
                Нота {questionIndex + 1} / {ROUND_SIZE}
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 font-bold text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Угадано: {score}
              </span>
              {streak > 0 && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 font-bold text-amber-300">
                  <Flame className="w-3.5 h-3.5" />
                  Серия: {streak}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => playTargetSound(target)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/15 px-3 py-1.5 font-semibold text-sky-200 hover:bg-sky-500/25 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Ещё раз
              </button>
              <button
                onClick={() => setRevealed(true)}
                disabled={revealed}
                className="inline-flex items-center gap-1.5 rounded-xl border border-purple-500/35 bg-purple-500/15 px-3 py-1.5 font-semibold text-purple-200 hover:bg-purple-500/25 cursor-pointer disabled:opacity-45"
              >
                <Eye className="w-3.5 h-3.5" />
                Показать на грифе
              </button>
              <button
                onClick={() => {
                  setStreak(0);
                  advanceNext(target.midi, cleanEarCount, score);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 font-semibold text-slate-300 hover:bg-slate-700 cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
                Пропустить
              </button>
            </div>
          </div>

          {/* Big Directional Feedback Box */}
          <div
            className={`rounded-2xl border p-5 flex items-center gap-4 transition ${
              directionHint.tone === 'good'
                ? 'border-emerald-400/60 bg-emerald-500/15'
                : directionHint.tone === 'close'
                  ? 'border-sky-400/50 bg-sky-500/15'
                  : directionHint.tone === 'warn'
                    ? 'border-amber-400/45 bg-amber-500/10'
                    : 'border-slate-800 bg-slate-950/75'
            }`}
          >
            <div
              className={`flex h-14 w-14 items-center justify-center rounded-2xl shrink-0 ${
                directionHint.tone === 'good'
                  ? 'bg-emerald-500 text-slate-950'
                  : directionHint.tone === 'close'
                    ? 'bg-sky-400 text-slate-950'
                    : directionHint.tone === 'warn'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-sky-300'
              }`}
            >
              {directionHint.icon === 'up' ? (
                <ArrowUp className="w-8 h-8" />
              ) : directionHint.icon === 'down' ? (
                <ArrowDown className="w-8 h-8" />
              ) : directionHint.icon === 'check' ? (
                <CheckCircle2 className="w-8 h-8" />
              ) : (
                <Ear className="w-7 h-7" />
              )}
            </div>
            <div>
              <div className="text-lg font-black text-white">{directionHint.title}</div>
              <div className="text-xs text-slate-300 mt-0.5">{directionHint.sub}</div>
            </div>
          </div>
        </div>
      )}

      {/* Round Finished Summary */}
      {roundFinished && (
        <div className="rounded-3xl border border-emerald-500/40 bg-emerald-950/30 p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-emerald-300 font-black text-xl">
              <Trophy className="w-6 h-6 text-amber-400" />
              Раунд тренировки слуха завершён!
            </div>
            <p className="text-sm text-slate-300">
              Без подсказки на слух: <strong>{cleanEarCount} из {ROUND_SIZE}</strong> • Всего угадано:{' '}
              <strong>{score}</strong> • Лучшая серия: <strong>{bestStreak}</strong>
            </p>
          </div>
          <button
            onClick={startRound}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-emerald-400 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Сыграть ещё раунд
          </button>
        </div>
      )}

      {/* Fretboard: always shows what YOU play live, and reveals Target only on hint/success! */}
      <Fretboard
        fretCount={preset.fretCount}
        targetStep={targetStepForBoard}
        detectedPosition={detectedPosition}
        detectedNoteName={frame.noteName}
        centsToTarget={revealed || justSolved ? centsToTarget : null}
        isMatched={justSolved || isMatchedNow}
        isBuzzing={frame.buzzing}
        holdProgress={holdProgress}
        signalRms={frame.rms}
        hitFlashKey={hitFlashKey}
        leftHanded={settings.leftHanded}
        showNoteNames={settings.showNoteNames}
        showAllNotes={settings.showFretboardNotes}
        previewVolume={settings.referenceVolume}
        synthTimbre={preset.synthTimbre}
        semitoneOffset={tuning}
      />

      {running && target && revealed && !justSolved && (
        <div className="text-center text-xs text-purple-300">
          Подсказка открыта: сыграйте{' '}
          <strong>
            {target.string}-ю струну, {target.fret === 0 ? 'открытую' : `${target.fret}-й лад`}
          </strong>{' '}
          ({fretToNoteName(target.string, target.fret, tuning)}).
        </div>
      )}
    </div>
  );
};
