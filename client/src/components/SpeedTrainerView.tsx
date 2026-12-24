import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Zap,
  Play,
  Square,
  Trophy,
  TrendingUp,
  Timer,
  Sparkles,
  Lightbulb,
} from 'lucide-react';
import type { NoteAttemptStat, UserSettings } from '../../../shared/types';
import {
  FINGER_INFO,
  centsBetweenFrequencies,
  fretToMidi,
  fretToNoteName,
  midiToFrequency,
  pickBestPositionForMidi,
} from '../audio/musicTheory';
import type { PitchFrame } from '../audio/pitchEngine';
import { evaluateLiveMentorFeedback } from '../audio/mentorEngine';
import { INSTRUMENT_PRESETS, getRightHandHint } from '../audio/instrumentPresets';
import { playMetronomeClick, playSuccessPing } from '../audio/synth';
import { SPEED_DRILLS } from '../data/curriculum';
import { Fretboard } from './Fretboard';
import { api } from '../api/client';

interface SpeedTrainerViewProps {
  bestBpmByLesson: Record<string, number>;
  frame: PitchFrame;
  connected: boolean;
  settings: UserSettings;
  onConnect: () => void;
  onSessionSaved: () => void;
  onBeforeStart?: (proceed: () => void) => void;
}

export const SpeedTrainerView: React.FC<SpeedTrainerViewProps> = ({
  bestBpmByLesson,
  frame,
  connected,
  settings,
  onConnect,
  onSessionSaved,
  onBeforeStart,
}) => {
  const [drillId, setDrillId] = useState(SPEED_DRILLS[0].id);
  const drill = useMemo(
    () => SPEED_DRILLS.find((d) => d.id === drillId) ?? SPEED_DRILLS[0],
    [drillId]
  );

  const [bpm, setBpm] = useState(drill.bpm);
  const [autoSpeedUp, setAutoSpeedUp] = useState(true);
  const [bpmStep, setBpmStep] = useState(4);
  const [active, setActive] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [cycleCount, setCycleCount] = useState(0);
  const [holdProgress, setHoldProgress] = useState(0);
  const [hitFlashKey, setHitFlashKey] = useState(0);
  const [metronomeBeat, setMetronomeBeat] = useState(0);
  const [lastTimingDeltaMs, setLastTimingDeltaMs] = useState<number | null>(null);
  const [cycleBanner, setCycleBanner] = useState<{
    text: string;
    tone: 'up' | 'steady' | 'down';
  } | null>(null);

  const holdStartRef = useRef<number | null>(null);
  const cooldownUntilRef = useRef<number>(0);
  const lastBeatTimeRef = useRef<number>(0);
  const cycleStartRef = useRef<number>(0);
  const cycleWrongRef = useRef<number>(0);
  const cycleClaritySumRef = useRef<number>(0);
  const cycleCentsSumRef = useRef<number>(0);
  const cycleSamplesRef = useRef<number>(0);
  const timingDeltasRef = useRef<number[]>([]);
  const lastWrongMarkRef = useRef<number>(0);
  const problemMapRef = useRef<Map<string, NoteAttemptStat>>(new Map());

  useEffect(() => {
    const savedBest = bestBpmByLesson[drill.id];
    setBpm(savedBest ? Math.max(drill.bpm, savedBest - 4) : drill.bpm);
    setActive(false);
    setStepIndex(0);
    setCycleCount(0);
    setCycleBanner(null);
    setLastTimingDeltaMs(null);
  }, [drill.id, drill.bpm, bestBpmByLesson]);

  const currentStep = drill.steps[stepIndex] ?? null;
  const upcomingSteps = useMemo(() => {
    if (drill.steps.length === 0) return [];
    return [
      drill.steps[(stepIndex + 1) % drill.steps.length],
      drill.steps[(stepIndex + 2) % drill.steps.length],
    ];
  }, [drill.steps, stepIndex]);

  const preset = INSTRUMENT_PRESETS[settings.guitarType];

  const targetFreq = currentStep
    ? midiToFrequency(
        fretToMidi(currentStep.string, currentStep.fret, preset.tuningOffset)
      )
    : null;

  const detectedPosition = useMemo(() => {
    if (frame.midi === null) return null;
    return pickBestPositionForMidi(
      frame.midi,
      currentStep,
      preset.fretCount,
      preset.tuningOffset
    );
  }, [frame.midi, currentStep, preset.fretCount, preset.tuningOffset]);

  const centsToTarget = useMemo(() => {
    if (!frame.frequency || !targetFreq) return null;
    return Math.round(centsBetweenFrequencies(frame.frequency, targetFreq));
  }, [frame.frequency, targetFreq]);

  const isMatchedNow =
    active &&
    currentStep !== null &&
    centsToTarget !== null &&
    Math.abs(centsToTarget) <= settings.toleranceCents &&
    frame.clarity >= settings.minClarity;

  const mentorFeedback = useMemo(
    () =>
      evaluateLiveMentorFeedback({
        active,
        guitarType: settings.guitarType,
        semitoneOffset: preset.tuningOffset,
        frame,
        targetStep: currentStep,
        detectedPosition,
        centsToTarget,
        isMatched: isMatchedNow,
        toleranceCents: settings.toleranceCents,
        lastTimingDeltaMs,
      }),
    [
      active,
      settings.guitarType,
      preset.tuningOffset,
      frame,
      currentStep,
      detectedPosition,
      centsToTarget,
      isMatchedNow,
      settings.toleranceCents,
      lastTimingDeltaMs,
    ]
  );

  const rightHandHint = useMemo(() => {
    if (!currentStep) return null;
    return getRightHandHint(settings.guitarType, currentStep.string, stepIndex);
  }, [settings.guitarType, currentStep, stepIndex]);

  // Metronome loop tracking exact beat timestamp for rhythm drift analysis
  useEffect(() => {
    if (!active) {
      setMetronomeBeat(0);
      return;
    }
    const intervalMs = Math.round((60 / Math.max(30, bpm)) * 1000);
    let beatIdx = 0;
    lastBeatTimeRef.current = performance.now();
    playMetronomeClick(true, settings.metronomeVolume);
    setMetronomeBeat(1);

    const id = window.setInterval(() => {
      beatIdx = (beatIdx + 1) % 4;
      lastBeatTimeRef.current = performance.now();
      playMetronomeClick(beatIdx === 0, settings.metronomeVolume);
      setMetronomeBeat(beatIdx + 1);
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [active, bpm, settings.metronomeVolume]);

  const completeCycle = useCallback(async () => {
    const durationSec = Math.max(
      1,
      Math.round((performance.now() - cycleStartRef.current) / 1000)
    );
    const totalNotes = drill.steps.length;
    const samples = cycleSamplesRef.current || 1;
    const avgClarity = cycleClaritySumRef.current / samples;
    const avgCentsOff = Math.round(cycleCentsSumRef.current / samples);
    const penalty = Math.min(40, cycleWrongRef.current * 5);
    const accuracy = Math.max(25, Math.min(100, 100 - penalty));

    const problemNotes = Array.from(problemMapRef.current.values())
      .filter((p) => p.misses > 0 || p.avgClarity < 0.85)
      .slice(0, 5);

    const completedBpm = bpm;
    setCycleCount((c) => c + 1);

    // Auto-BPM progression logic
    if (autoSpeedUp) {
      if (accuracy >= 85 && avgClarity >= 0.83) {
        const nextBpm = Math.min(180, completedBpm + bpmStep);
        setBpm(nextBpm);
        setCycleBanner({
          tone: 'up',
          text: `Круг пройден чисто (${accuracy}% • чистота ${Math.round(avgClarity * 100)}%)! Авторазгон: ${completedBpm} → ${nextBpm} BPM 🚀`,
        });
      } else if (accuracy < 70) {
        const nextBpm = Math.max(40, completedBpm - bpmStep);
        setBpm(nextBpm);
        setCycleBanner({
          tone: 'down',
          text: `Точность ${accuracy}% — наставник чуть снизил темп до ${nextBpm} BPM, чтобы закрепить чистоту.`,
        });
      } else {
        setCycleBanner({
          tone: 'steady',
          text: `Хороший круг (${accuracy}%)! Закрепляем темп ${completedBpm} BPM — нужно ≥85% для ускорения.`,
        });
      }
    } else {
      setCycleBanner({
        tone: 'steady',
        text: `Круг завершён: точность ${accuracy}%, чистота ${Math.round(avgClarity * 100)}% на ${completedBpm} BPM.`,
      });
    }

    // Save cycle session to SQLite to track BPM personal bests & progress
    try {
      await api.createSession({
        lessonId: drill.id,
        lessonTitle: drill.title,
        category: 'speed',
        mode: 'speed',
        bpm: completedBpm,
        durationSec,
        totalNotes,
        cleanHits: totalNotes,
        accuracy,
        avgClarity: Number(avgClarity.toFixed(2)),
        avgCentsOff,
        problemNotes,
      });
      onSessionSaved();
    } catch (err) {
      console.error('Failed to save speed cycle:', err);
    }

    // Reset counters for next continuous loop
    cycleStartRef.current = performance.now();
    cycleWrongRef.current = 0;
    cycleClaritySumRef.current = 0;
    cycleCentsSumRef.current = 0;
    cycleSamplesRef.current = 0;
    timingDeltasRef.current = [];
    problemMapRef.current = new Map();
    setStepIndex(0);
  }, [drill, bpm, autoSpeedUp, bpmStep, onSessionSaved]);

  // Real-time evaluation loop (faster hold duration for speed drills!)
  const effectiveHoldMs = Math.max(55, Math.min(settings.holdDurationMs, Math.round((60 / bpm) * 1000 * 0.22)));

  useEffect(() => {
    if (!active || !currentStep || !targetFreq) return;
    const now = frame.timestamp || performance.now();
    if (now < cooldownUntilRef.current) return;

    const noteKey = `${currentStep.string}:${currentStep.fret}`;

    if (isMatchedNow && centsToTarget !== null) {
      cycleClaritySumRef.current += frame.clarity;
      cycleCentsSumRef.current += Math.abs(centsToTarget);
      cycleSamplesRef.current += 1;

      if (holdStartRef.current === null) {
        holdStartRef.current = now;
      }
      const heldMs = now - holdStartRef.current;
      setHoldProgress(Math.min(1, heldMs / effectiveHoldMs));

      if (heldMs >= effectiveHoldMs) {
        // Measure timing offset against nearest metronome beat
        const beatMs = (60 / Math.max(30, bpm)) * 1000;
        const sinceLastBeat = now - lastBeatTimeRef.current;
        const delta =
          sinceLastBeat <= beatMs / 2 ? sinceLastBeat : sinceLastBeat - beatMs;
        setLastTimingDeltaMs(Math.round(delta));
        timingDeltasRef.current.push(delta);

        holdStartRef.current = null;
        setHoldProgress(0);
        setHitFlashKey((k) => k + 1);
        playSuccessPing(settings.referenceVolume * 0.35);

        const nextIdx = stepIndex + 1;
        if (nextIdx >= drill.steps.length) {
          cooldownUntilRef.current = now + 260;
          void completeCycle();
        } else {
          cooldownUntilRef.current = now + 95;
          setStepIndex(nextIdx);
        }
      }
    } else {
      holdStartRef.current = null;
      setHoldProgress(0);
      if (
        frame.active &&
        (frame.midi !== null || frame.buzzing) &&
        now - lastWrongMarkRef.current > 650
      ) {
        lastWrongMarkRef.current = now;
        cycleWrongRef.current += 1;
        const prev = problemMapRef.current.get(noteKey) ?? {
          string: currentStep.string,
          fret: currentStep.fret,
          noteName: fretToNoteName(
            currentStep.string,
            currentStep.fret,
            preset.tuningOffset
          ),
          hits: 0,
          misses: 0,
          avgCentsOff: Math.abs(centsToTarget ?? 0),
          avgClarity: frame.clarity,
        };
        prev.misses += 1;
        prev.avgClarity = Number(((prev.avgClarity + frame.clarity) / 2).toFixed(2));
        problemMapRef.current.set(noteKey, prev);
      }
    }
  }, [
    active,
    currentStep,
    targetFreq,
    frame,
    isMatchedNow,
    centsToTarget,
    effectiveHoldMs,
    bpm,
    stepIndex,
    drill.steps.length,
    settings.referenceVolume,
    completeCycle,
  ]);

  const runStart = () => {
    if (!connected) onConnect();
    cycleStartRef.current = performance.now();
    cycleWrongRef.current = 0;
    cycleClaritySumRef.current = 0;
    cycleCentsSumRef.current = 0;
    cycleSamplesRef.current = 0;
    problemMapRef.current = new Map();
    holdStartRef.current = null;
    cooldownUntilRef.current = 0;
    setStepIndex(0);
    setCycleCount(0);
    setCycleBanner(null);
    setActive(true);
  };

  const handleStart = () => {
    if (onBeforeStart) {
      onBeforeStart(runStart);
    } else {
      runStart();
    }
  };

  const personalBest = bestBpmByLesson[drill.id] ?? 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Drill List */}
      <aside className="lg:col-span-4 xl:col-span-3 space-y-2">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1 mb-2">
          Упражнения на технику и скорость
        </div>
        {SPEED_DRILLS.map((item) => {
          const best = bestBpmByLesson[item.id];
          const isSelected = item.id === drill.id;
          return (
            <button
              key={item.id}
              onClick={() => setDrillId(item.id)}
              className={`w-full text-left rounded-2xl border p-3.5 transition cursor-pointer ${
                isSelected
                  ? 'border-amber-400/60 bg-amber-500/10 shadow-lg shadow-amber-950/30'
                  : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-sm text-white">{item.title}</div>
                {best && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300 shrink-0">
                    <Trophy className="w-3 h-3" />
                    {best}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-400 line-clamp-2">{item.subtitle}</p>
            </button>
          );
        })}
      </aside>

      {/* Main Speed Trainer */}
      <section className="lg:col-span-8 xl:col-span-9 space-y-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                  <Zap className="w-3 h-3" />
                  Тренажёр скорости
                </span>
                {personalBest > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                    <Trophy className="w-3 h-3" />
                    Рекорд: {personalBest} BPM
                  </span>
                )}
                {cycleCount > 0 && (
                  <span className="text-xs text-slate-400">Кругов: {cycleCount}</span>
                )}
              </div>
              <h2 className="mt-1.5 text-xl sm:text-2xl font-bold text-white">
                {drill.title}
              </h2>
              <p className="mt-1 text-sm text-slate-300">{drill.description}</p>
            </div>

            <div>
              {!active ? (
                <button
                  onClick={handleStart}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-amber-300 shadow-lg shadow-amber-500/20 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Запустить тренажёр
                </button>
              ) : (
                <button
                  onClick={() => setActive(false)}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-500/20 border border-rose-500/40 px-4 py-2.5 text-sm font-semibold text-rose-200 hover:bg-rose-500/30 cursor-pointer"
                >
                  <Square className="w-4 h-4 fill-current" />
                  Стоп
                </button>
              )}
            </div>
          </div>

          {/* Speed & Auto-BPM Controls */}
          <div className="mt-4 flex flex-wrap items-center gap-3 pt-3 border-t border-slate-800 text-xs">
            <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5">
              <Timer className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-slate-400">Темп:</span>
              <input
                type="range"
                min={40}
                max={180}
                value={bpm}
                onChange={(e) => setBpm(Number(e.target.value))}
                className="w-28 accent-amber-400"
              />
              <span className="font-mono font-black text-amber-300 text-sm w-16">
                {bpm} BPM
              </span>
              {active && (
                <div className="flex gap-1">
                  {[1, 2, 3, 4].map((b) => (
                    <span
                      key={b}
                      className={`h-2.5 w-2.5 rounded-full transition ${
                        metronomeBeat === b
                          ? b === 1
                            ? 'bg-amber-400 scale-125'
                            : 'bg-sky-400'
                          : 'bg-slate-700'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>

            <label className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSpeedUp}
                onChange={(e) => setAutoSpeedUp(e.target.checked)}
                className="accent-emerald-500"
              />
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-slate-200">Авторазгон BPM</span>
            </label>

            {autoSpeedUp && (
              <select
                value={bpmStep}
                onChange={(e) => setBpmStep(Number(e.target.value))}
                className="rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-slate-200"
              >
                <option value={2}>Шаг +2 BPM</option>
                <option value={4}>Шаг +4 BPM</option>
                <option value={6}>Шаг +6 BPM</option>
              </select>
            )}
          </div>
        </div>

        {/* Auto-BPM Banner */}
        {cycleBanner && (
          <div
            className={`rounded-2xl border px-4 py-3 text-sm font-semibold flex items-center gap-2 ${
              cycleBanner.tone === 'up'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                : cycleBanner.tone === 'down'
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                  : 'border-sky-500/40 bg-sky-500/15 text-sky-200'
            }`}
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            {cycleBanner.text}
          </div>
        )}

        {/* Live Mentor + Rhythm Timing Indicator */}
        <div
          className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
            mentorFeedback.tone === 'good'
              ? 'border-emerald-500/40 bg-emerald-500/10'
              : mentorFeedback.tone === 'warn'
                ? 'border-amber-500/40 bg-amber-500/10'
                : mentorFeedback.tone === 'error'
                  ? 'border-rose-500/40 bg-rose-500/10'
                  : 'border-slate-800 bg-slate-900/75'
          }`}
        >
          <div className="flex items-center gap-3">
            {currentStep && (
              <div
                className="flex h-10 w-10 items-center justify-center rounded-xl text-base font-black text-slate-950 shrink-0"
                style={{ backgroundColor: FINGER_INFO[currentStep.finger].color }}
              >
                {FINGER_INFO[currentStep.finger].short}
              </div>
            )}
            <div>
              <div className="text-sm font-bold text-white">{mentorFeedback.headline}</div>
              <div className="text-xs text-slate-300">
                {mentorFeedback.detail}
                {rightHandHint && (
                  <span className="ml-2 text-sky-300 font-semibold">
                    • Правая рука: {rightHandHint.badge}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Rhythm timing gauge */}
          {active && lastTimingDeltaMs !== null && (
            <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-3 py-1.5 text-center min-w-[140px]">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Попадание в ритм
              </div>
              <div
                className={`text-xs font-bold font-mono ${
                  Math.abs(lastTimingDeltaMs) <= 65
                    ? 'text-emerald-400'
                    : 'text-amber-300'
                }`}
              >
                {Math.abs(lastTimingDeltaMs) <= 65
                  ? 'Точно в долю ✓'
                  : lastTimingDeltaMs < 0
                    ? `Спешите (${lastTimingDeltaMs} мс)`
                    : `Позже (+${lastTimingDeltaMs} мс)`}
              </div>
            </div>
          )}
        </div>

        {/* Animated Fretboard */}
        <Fretboard
          fretCount={preset.fretCount}
          targetStep={currentStep}
          upcomingSteps={upcomingSteps}
          detectedPosition={detectedPosition}
          detectedNoteName={frame.noteName}
          centsToTarget={centsToTarget}
          isMatched={isMatchedNow}
          isBuzzing={frame.buzzing}
          holdProgress={holdProgress}
          signalRms={frame.rms}
          hitFlashKey={hitFlashKey}
          leftHanded={settings.leftHanded}
          showNoteNames={settings.showNoteNames}
          previewVolume={settings.referenceVolume}
          synthTimbre={preset.synthTimbre}
          semitoneOffset={preset.tuningOffset}
        />

        {/* Progress strip */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
          <div className="flex justify-between text-xs text-slate-400 mb-2">
            <span>
              Шаг {stepIndex + 1} из {drill.steps.length}
            </span>
            <span>Зацикленное выполнение с автоматическим отслеживанием темпа</span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-150"
              style={{ width: `${Math.round(((stepIndex + 1) / drill.steps.length) * 100)}%` }}
            />
          </div>
        </div>

        {/* Tips */}
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300 mb-2">
            <Lightbulb className="w-4 h-4" />
            Советы наставника по технике
          </div>
          <ul className="space-y-1 text-sm text-slate-300">
            {drill.tips.map((t, i) => (
              <li key={i}>• {t}</li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
};
