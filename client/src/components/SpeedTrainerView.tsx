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
  Drum,
  Maximize2,
  Minimize2,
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
import { MissDetector, NoteGate, beatOffsetMs, silenceFrame } from '../audio/noteGate';
import { getEffectiveTuning } from '../audio/effectiveTuning';
import { revealOnSmallScreen } from '../useDevice';
import { playSuccessPing } from '../audio/synth';
import {
  DRUM_PATTERNS,
  GrooveBackingPlayer,
  type DrumPatternId,
} from '../audio/drumGrooves';
import { SPEED_DRILLS } from '../data/curriculum';
import { Fretboard } from './Fretboard';
import { PickOtherButton } from './PickOtherButton';
import { TabHighway } from './TabHighway';
import { StaffHighway } from './StaffNotation';
import { LeftHandGuide } from './LeftHandGuide';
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
  const [groovePattern, setGroovePattern] = useState<DrumPatternId>('click');
  const [zenMode, setZenMode] = useState(false);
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

  const stageRef = useRef<HTMLElement | null>(null);
  const pickerRef = useRef<HTMLElement | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const cooldownUntilRef = useRef<number>(0);
  const lastBeatTimeRef = useRef<number>(0);
  const cycleStartRef = useRef<number>(0);
  const cycleWrongRef = useRef<number>(0);
  const cycleClaritySumRef = useRef<number>(0);
  const cycleCentsSumRef = useRef<number>(0);
  const cycleSamplesRef = useRef<number>(0);
  const timingDeltasRef = useRef<number[]>([]);
  const noteGateRef = useRef(new NoteGate());
  const missDetectorRef = useRef(new MissDetector());
  const bestBpmRef = useRef(bestBpmByLesson);
  bestBpmRef.current = bestBpmByLesson;
  const problemMapRef = useRef<Map<string, NoteAttemptStat>>(new Map());
  const groovePlayerRef = useRef<GrooveBackingPlayer | null>(null);

  useEffect(() => {
    return () => {
      groovePlayerRef.current?.dispose();
      groovePlayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!zenMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZenMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zenMode]);

  useEffect(() => {
    // Рекорды читаем через ref: они обновляются после каждого круга и не должны его прерывать
    const savedBest = bestBpmRef.current[drill.id];
    setBpm(savedBest ? Math.max(drill.bpm, savedBest - 4) : drill.bpm);
    setActive(false);
    setStepIndex(0);
    setCycleCount(0);
    setCycleBanner(null);
    setLastTimingDeltaMs(null);
  }, [drill.id, drill.bpm]);

  const currentStep = drill.steps[stepIndex] ?? null;
  const upcomingSteps = useMemo(() => {
    if (drill.steps.length === 0) return [];
    return [
      drill.steps[(stepIndex + 1) % drill.steps.length],
      drill.steps[(stepIndex + 2) % drill.steps.length],
    ];
  }, [drill.steps, stepIndex]);

  const preset = INSTRUMENT_PRESETS[settings.guitarType];
  const tuning = getEffectiveTuning(settings);

  const targetFreq = currentStep
    ? midiToFrequency(
        fretToMidi(currentStep.string, currentStep.fret, tuning)
      )
    : null;

  const detectedPosition = useMemo(() => {
    if (frame.midi === null) return null;
    return pickBestPositionForMidi(
      frame.midi,
      currentStep,
      preset.fretCount,
      tuning
    );
  }, [frame.midi, currentStep, preset.fretCount, tuning]);

  const centsToTarget = useMemo(() => {
    if (!frame.frequency || !targetFreq) return null;
    return Math.round(centsBetweenFrequencies(frame.frequency, targetFreq));
  }, [frame.frequency, targetFreq]);

  const targetMidi = currentStep ? fretToMidi(currentStep.string, currentStep.fret, tuning) : null;
  const isPitchMatched =
    centsToTarget !== null &&
    Math.abs(centsToTarget) <= settings.toleranceCents &&
    frame.clarity >= settings.minClarity;
  const isMatchedNow =
    active &&
    targetMidi !== null &&
    (noteGateRef.current.isEcho(frame)
      ? isPitchMatched && noteGateRef.current.allowsLegato(targetMidi, frame.timestamp)
      : isPitchMatched || frame.struckMidi === targetMidi);
  // Эхо прошлой ноты не показываем как «другую струну»
  const mentorFrame =
    active && !isMatchedNow && noteGateRef.current.isEcho(frame) ? silenceFrame(frame) : frame;

  const mentorFeedback = useMemo(
    () =>
      evaluateLiveMentorFeedback({
        active,
        guitarType: settings.guitarType,
        semitoneOffset: tuning,
        frame: mentorFrame,
        targetStep: currentStep,
        detectedPosition: mentorFrame.midi === null ? null : detectedPosition,
        centsToTarget: mentorFrame.frequency === null ? null : centsToTarget,
        isMatched: isMatchedNow,
        toleranceCents: settings.toleranceCents,
        lastTimingDeltaMs,
      }),
    [
      active,
      settings.guitarType,
      tuning,
      mentorFrame,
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

  // Start/Stop GrooveBackingPlayer ONLY when active toggles (seamless on-the-fly BPM & groove changes!)
  useEffect(() => {
    if (!active) {
      groovePlayerRef.current?.stop();
      setMetronomeBeat(0);
      return;
    }
    if (!groovePlayerRef.current) {
      groovePlayerRef.current = new GrooveBackingPlayer({
        bpm,
        pattern: groovePattern,
        volume: settings.metronomeVolume,
        onBeat: (beat1to4, perfTs) => {
          lastBeatTimeRef.current = perfTs;
          setMetronomeBeat(beat1to4);
        },
      });
    } else {
      groovePlayerRef.current.updateConfig({
        bpm,
        pattern: groovePattern,
        volume: settings.metronomeVolume,
      });
    }
    groovePlayerRef.current.start();
    return () => {
      groovePlayerRef.current?.stop();
    };
  }, [active]);

  // Live on-the-fly BPM / groove / volume updates without restarting rhythm!
  useEffect(() => {
    groovePlayerRef.current?.updateConfig({
      bpm,
      pattern: groovePattern,
      volume: settings.metronomeVolume,
    });
  }, [bpm, groovePattern, settings.metronomeVolume]);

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

    // Сразу начинаем новый круг, не дожидаясь сервера: ученик уже играет дальше
    cycleStartRef.current = performance.now();
    cycleWrongRef.current = 0;
    cycleClaritySumRef.current = 0;
    cycleCentsSumRef.current = 0;
    cycleSamplesRef.current = 0;
    timingDeltasRef.current = [];
    problemMapRef.current = new Map();
    setStepIndex(0);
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

  }, [drill, bpm, autoSpeedUp, bpmStep, onSessionSaved]);

  // Real-time evaluation loop (faster hold duration for speed drills!)
  const effectiveHoldMs = Math.max(55, Math.min(settings.holdDurationMs, Math.round((60 / bpm) * 1000 * 0.22)));

  useEffect(() => {
    if (!active || !currentStep || !targetFreq) return;
    const now = frame.timestamp || performance.now();
    if (now < cooldownUntilRef.current) return;
    if (noteGateRef.current.isRinging(frame)) return;

    const noteKey = `${currentStep.string}:${currentStep.fret}`;

    if (isMatchedNow) {
      missDetectorRef.current.push(false, now);
      if (isPitchMatched && centsToTarget !== null) {
        cycleClaritySumRef.current += frame.clarity;
        cycleCentsSumRef.current += Math.abs(centsToTarget);
        cycleSamplesRef.current += 1;
      }

      if (holdStartRef.current === null) {
        holdStartRef.current = now;
      }
      const heldMs = now - holdStartRef.current;
      setHoldProgress(Math.min(1, heldMs / effectiveHoldMs));

      if (heldMs >= effectiveHoldMs) {
        // Measure timing offset against nearest metronome beat
        const beatMs = (60 / Math.max(30, bpm)) * 1000;
        const delta = beatOffsetMs(
          frame.onsetAt,
          holdStartRef.current,
          lastBeatTimeRef.current,
          beatMs
        );
        setLastTimingDeltaMs(Math.round(delta));
        timingDeltasRef.current.push(delta);

        noteGateRef.current.hit(
          fretToMidi(currentStep.string, currentStep.fret, tuning),
          frame.onsetId,
          now
        );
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
        missDetectorRef.current.push(
          !noteGateRef.current.isEcho(frame) &&
            frame.active &&
            (frame.midi !== null || frame.buzzing),
          now
        )
      ) {
        cycleWrongRef.current += 1;
        const prev = problemMapRef.current.get(noteKey) ?? {
          string: currentStep.string,
          fret: currentStep.fret,
          noteName: fretToNoteName(
            currentStep.string,
            currentStep.fret,
            tuning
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
    noteGateRef.current.reset();
    missDetectorRef.current.reset();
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
      {/* Fullscreen Zen / Music Stand Overlay */}
      {zenMode && (
        <div className="zen fixed inset-0 z-50 bg-slate-950/98 backdrop-blur-xl flex flex-col justify-between safe-pad overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-3">
              <h2 className="text-lg sm:text-xl font-black text-white">{drill.title}</h2>
              <span className="rounded-lg bg-amber-500/15 border border-amber-500/35 px-2.5 py-1 text-xs font-mono font-bold text-amber-300">
                {bpm} BPM
              </span>
              {cycleCount > 0 && (
                <span className="text-xs text-slate-400">Круг {cycleCount + 1}</span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {!active ? (
                <button
                  onClick={handleStart}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-black text-slate-950 hover:bg-amber-300 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Старт
                </button>
              ) : (
                <button
                  onClick={() => setActive(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 border border-rose-500/40 px-4 py-2 text-xs font-bold text-rose-200 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Стоп
                </button>
              )}

              <select
                value={groovePattern}
                onChange={(e) => setGroovePattern(e.target.value as DrumPatternId)}
                className="rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-2 text-xs text-slate-200"
              >
                {DRUM_PATTERNS.map((p) => (
                  <option key={p.id} value={p.id}>
                    🥁 {p.shortLabel}
                  </option>
                ))}
              </select>

              <button
                onClick={() => setZenMode(false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-700 cursor-pointer"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                Выйти (Esc)
              </button>
            </div>
          </div>

          <div className="zen-stage my-auto py-4 space-y-4 max-w-6xl w-full mx-auto">
            {currentStep && (
              <div className="zen-extra flex flex-wrap items-center justify-between gap-3">
                <div className="flex-1 min-w-[240px] rounded-2xl border border-slate-800 bg-slate-900/75 px-4 py-3 flex items-center gap-3">
                  <div
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-base font-black text-slate-950 shrink-0"
                    style={{ backgroundColor: FINGER_INFO[currentStep.finger].color }}
                  >
                    {FINGER_INFO[currentStep.finger].short}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white">{mentorFeedback.headline}</div>
                    <div className="text-xs text-slate-300">{mentorFeedback.detail}</div>
                  </div>
                </div>
                <LeftHandGuide
                  activeFinger={currentStep.finger}
                  nextFinger={upcomingSteps[0]?.finger ?? null}
                  leftHanded={settings.leftHanded}
                  compact
                />
              </div>
            )}

            {settings.showStaffNotation && (
              <div className="zen-extra">
                <StaffHighway
                  steps={drill.steps}
                  stepIndex={stepIndex}
                  active={active}
                  isMatched={isMatchedNow}
                  semitoneOffset={tuning}
                />
              </div>
            )}

            <TabHighway
              steps={drill.steps}
              stepIndex={stepIndex}
              active={active}
              isMatched={isMatchedNow}
              holdProgress={holdProgress}
              semitoneOffset={tuning}
            />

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
              showAllNotes={settings.showFretboardNotes}
              previewVolume={settings.referenceVolume}
              synthTimbre={preset.synthTimbre}
              semitoneOffset={tuning}
            />
          </div>

          <div className="zen-extra text-center text-xs text-slate-500">
            Тренажёр скорости • Режим пюпитра • Нажмите Esc для выхода
          </div>
        </div>
      )}

      {/* Drill List */}
      <aside ref={pickerRef} className="order-last lg:order-none lg:col-span-4 xl:col-span-3 space-y-2 scroll-mt-32">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1 mb-2">
          Упражнения на технику и скорость
        </div>
        {SPEED_DRILLS.map((item) => {
          const best = bestBpmByLesson[item.id];
          const isSelected = item.id === drill.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setDrillId(item.id);
                revealOnSmallScreen(stageRef.current);
              }}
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
      <section ref={stageRef} className="min-w-0 lg:col-span-8 xl:col-span-9 space-y-4 scroll-mt-32">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                  <Zap className="w-3 h-3" />
                  Тренажёр скорости
                </span>
                <PickOtherButton label="Другое упражнение" targetRef={pickerRef} />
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

            <div className="flex items-center gap-2">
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

              <button
                onClick={() => setZenMode(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/90 px-3.5 py-2.5 text-sm font-medium text-emerald-300 hover:bg-slate-700 cursor-pointer"
                title="Развернуть на весь экран (Режим пюпитра)"
              >
                <Maximize2 className="w-4 h-4" />
                Пюпитр
              </button>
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

            {/* Drum groove selector */}
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-1.5">
              <Drum className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <select
                value={groovePattern}
                onChange={(e) => setGroovePattern(e.target.value as DrumPatternId)}
                className="bg-transparent text-slate-200 font-semibold focus:outline-none cursor-pointer"
              >
                {DRUM_PATTERNS.map((p) => (
                  <option key={p.id} value={p.id} className="bg-slate-900 text-slate-100">
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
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

        {/* Live Mentor + Left-Hand Guide + Rhythm Timing Indicator */}
        <div className="flex flex-col md:flex-row items-stretch gap-3">
          <div
            className={`flex-1 rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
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

          {currentStep && (
            <LeftHandGuide
              activeFinger={currentStep.finger}
              nextFinger={upcomingSteps[0]?.finger ?? null}
              leftHanded={settings.leftHanded}
            />
          )}
        </div>

        {/* Classical Staff Notation */}
        {settings.showStaffNotation && (
          <StaffHighway
            steps={drill.steps}
            stepIndex={stepIndex}
            active={active}
            isMatched={isMatchedNow}
            semitoneOffset={tuning}
          />
        )}

        {/* Scrolling Tablature */}
        <TabHighway
          steps={drill.steps}
          stepIndex={stepIndex}
          active={active}
          isMatched={isMatchedNow}
          holdProgress={holdProgress}
          semitoneOffset={tuning}
          compact
        />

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
          showAllNotes={settings.showFretboardNotes}
          previewVolume={settings.referenceVolume}
          synthTimbre={preset.synthTimbre}
          semitoneOffset={tuning}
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
