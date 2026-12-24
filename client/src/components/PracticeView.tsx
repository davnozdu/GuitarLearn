import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  RotateCcw,
  Volume2,
  CheckCircle2,
  CircleDot,
  Square,
  Timer,
  Sparkles,
  Lightbulb,
  ChevronRight,
} from 'lucide-react';
import type {
  Lesson,
  LessonCategory,
  NoteAttemptStat,
  UserSettings,
} from '../../../shared/types';
import {
  FINGER_INFO,
  centsBetweenFrequencies,
  fretToMidi,
  fretToNoteName,
  midiToFrequency,
  pickBestPositionForMidi,
} from '../audio/musicTheory';
import type { PitchFrame } from '../audio/pitchEngine';
import { playFretNote, playMetronomeClick, playSuccessPing } from '../audio/synth';
import { Fretboard } from './Fretboard';
import { api } from '../api/client';

interface PracticeViewProps {
  lessons: Lesson[];
  completedLessonIds: string[];
  initialLessonId?: string | null;
  frame: PitchFrame;
  connected: boolean;
  isRecording: boolean;
  settings: UserSettings;
  onConnect: () => void;
  onStartRecording: () => void;
  onStopRecording: () => Promise<{ blob: Blob; durationSec: number } | null>;
  onSessionSaved: () => void;
}

const CATEGORY_LABELS: Record<LessonCategory | 'all', string> = {
  all: 'Все',
  basics: 'Основы',
  warmup: 'Разминка',
  melody: 'Мелодии',
  scale: 'Гаммы',
  chords: 'Аккорды',
  custom: 'Мои песни',
};

interface RunningNoteMetric {
  string: number;
  fret: number;
  noteName: string;
  hits: number;
  misses: number;
  centsSum: number;
  claritySum: number;
  samples: number;
}

export const PracticeView: React.FC<PracticeViewProps> = ({
  lessons,
  completedLessonIds,
  initialLessonId,
  frame,
  connected,
  isRecording,
  settings,
  onConnect,
  onStartRecording,
  onStopRecording,
  onSessionSaved,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<LessonCategory | 'all'>('all');
  const [selectedLessonId, setSelectedLessonId] = useState<string>(
    initialLessonId || lessons[0]?.id || ''
  );

  useEffect(() => {
    if (initialLessonId && lessons.some((l) => l.id === initialLessonId)) {
      setSelectedLessonId(initialLessonId);
    }
  }, [initialLessonId, lessons]);

  const lesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) ?? lessons[0],
    [lessons, selectedLessonId]
  );

  const filteredLessons = useMemo(
    () =>
      categoryFilter === 'all'
        ? lessons
        : lessons.filter((l) => l.category === categoryFilter),
    [lessons, categoryFilter]
  );

  const [mode, setMode] = useState<'wait' | 'metronome'>('wait');
  const [bpm, setBpm] = useState<number>(lesson?.bpm ?? settings.defaultBpm);
  const [active, setActive] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [holdProgress, setHoldProgress] = useState(0);
  const [hitFlashKey, setHitFlashKey] = useState(0);
  const [finishedSummary, setFinishedSummary] = useState<{
    accuracy: number;
    avgClarity: number;
    avgCentsOff: number;
    durationSec: number;
    problemNotes: NoteAttemptStat[];
    recordingSaved: boolean;
  } | null>(null);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [recordTakeEnabled, setRecordTakeEnabled] = useState(false);
  const [metronomeBeat, setMetronomeBeat] = useState(0);

  // Refs for accurate 60fps matching without stale closures
  const holdStartRef = useRef<number | null>(null);
  const cooldownUntilRef = useRef<number>(0);
  const sessionStartRef = useRef<number>(0);
  const metricsRef = useRef<Map<string, RunningNoteMetric>>(new Map());
  const cleanHitsRef = useRef<number>(0);
  const wrongSamplesRef = useRef<number>(0);
  const lastWrongMarkRef = useRef<number>(0);
  const previewTimersRef = useRef<number[]>([]);

  useEffect(() => {
    if (lesson) {
      setBpm(lesson.bpm);
      setActive(false);
      setStepIndex(0);
      setHoldProgress(0);
      setFinishedSummary(null);
    }
  }, [lesson?.id]);

  // Cleanup preview timeouts on unmount
  useEffect(() => {
    return () => {
      previewTimersRef.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const currentStep = lesson?.steps[stepIndex] ?? null;
  const nextStep = lesson?.steps[stepIndex + 1] ?? null;

  const targetMidi = currentStep
    ? fretToMidi(currentStep.string, currentStep.fret)
    : null;
  const targetFreq = targetMidi !== null ? midiToFrequency(targetMidi) : null;

  const detectedPosition = useMemo(() => {
    if (frame.midi === null) return null;
    return pickBestPositionForMidi(frame.midi, currentStep, 12);
  }, [frame.midi, currentStep]);

  const centsToTarget = useMemo(() => {
    if (!frame.frequency || !targetFreq) return null;
    return Math.round(centsBetweenFrequencies(frame.frequency, targetFreq));
  }, [frame.frequency, targetFreq]);

  const isTargetMatchedNow =
    active &&
    currentStep !== null &&
    centsToTarget !== null &&
    Math.abs(centsToTarget) <= settings.toleranceCents &&
    frame.clarity >= settings.minClarity;

  const finishLesson = useCallback(async () => {
    if (!lesson) return;
    setActive(false);
    setHoldProgress(0);

    const durationSec = Math.max(1, Math.round((performance.now() - sessionStartRef.current) / 1000));
    const totalNotes = lesson.steps.length;
    const cleanHits = Math.min(totalNotes, cleanHitsRef.current);

    const metricsList = Array.from(metricsRef.current.values());
    const totalSamples = metricsList.reduce((acc, m) => acc + m.samples, 0) || 1;
    const avgClarity =
      metricsList.reduce((acc, m) => acc + m.claritySum, 0) / totalSamples;
    const avgCentsOff = Math.round(
      metricsList.reduce((acc, m) => acc + m.centsSum, 0) / totalSamples
    );

    const penalty = Math.min(35, wrongSamplesRef.current * 4);
    const rawAccuracy = Math.round((cleanHits / Math.max(1, totalNotes)) * 100);
    const accuracy = Math.max(20, Math.min(100, rawAccuracy - Math.round(penalty * 0.5)));

    const problemNotes: NoteAttemptStat[] = metricsList
      .map((m) => ({
        string: m.string,
        fret: m.fret,
        noteName: m.noteName,
        hits: m.hits,
        misses: m.misses,
        avgCentsOff: m.samples > 0 ? Math.round(m.centsSum / m.samples) : 0,
        avgClarity: m.samples > 0 ? Number((m.claritySum / m.samples).toFixed(2)) : 0,
      }))
      .filter((m) => m.misses > 0 || m.avgCentsOff > 18 || m.avgClarity < 0.86)
      .sort((a, b) => b.misses - a.misses || b.avgCentsOff - a.avgCentsOff)
      .slice(0, 5);

    let recordingSaved = false;
    if (isRecording) {
      try {
        const rec = await onStopRecording();
        if (rec) {
          await api.uploadRecording({
            blob: rec.blob,
            lessonId: lesson.id,
            lessonTitle: lesson.title,
            durationSec: rec.durationSec,
            bpm,
            accuracy,
            avgClarity: Number(avgClarity.toFixed(2)),
            notes: `Режим: ${mode === 'wait' ? 'Ожидание' : 'Метроном'}`,
          });
          recordingSaved = true;
        }
      } catch (err) {
        console.error('Failed to upload recording:', err);
      }
    }

    setFinishedSummary({
      accuracy,
      avgClarity: Number(avgClarity.toFixed(2)),
      avgCentsOff,
      durationSec,
      problemNotes,
      recordingSaved,
    });

    try {
      await api.createSession({
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        category: lesson.category,
        mode,
        bpm,
        durationSec,
        totalNotes,
        cleanHits,
        accuracy,
        avgClarity: Number(avgClarity.toFixed(2)),
        avgCentsOff,
        problemNotes,
      });
      onSessionSaved();
    } catch (err) {
      console.error('Failed to save session:', err);
    }
  }, [lesson, bpm, mode, isRecording, onStopRecording, onSessionSaved]);

  // Metronome loop when active in metronome mode
  useEffect(() => {
    if (!active || mode !== 'metronome') {
      setMetronomeBeat(0);
      return;
    }
    const intervalMs = Math.round((60 / Math.max(30, bpm)) * 1000);
    let beatCount = 0;
    playMetronomeClick(true, settings.metronomeVolume);
    setMetronomeBeat(1);

    const id = window.setInterval(() => {
      beatCount = (beatCount + 1) % 4;
      playMetronomeClick(beatCount === 0, settings.metronomeVolume);
      setMetronomeBeat(beatCount + 1);
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [active, mode, bpm, settings.metronomeVolume]);

  // Real-time pitch evaluation loop driven by incoming pitch frames
  useEffect(() => {
    if (!active || !lesson || !currentStep || !targetFreq) return;
    const now = frame.timestamp || performance.now();
    if (now < cooldownUntilRef.current) return;

    const noteKey = `${currentStep.string}:${currentStep.fret}`;
    const getOrCreateMetric = () => {
      let m = metricsRef.current.get(noteKey);
      if (!m) {
        m = {
          string: currentStep.string,
          fret: currentStep.fret,
          noteName: fretToNoteName(currentStep.string, currentStep.fret),
          hits: 0,
          misses: 0,
          centsSum: 0,
          claritySum: 0,
          samples: 0,
        };
        metricsRef.current.set(noteKey, m);
      }
      return m;
    };

    if (isTargetMatchedNow && centsToTarget !== null) {
      const metric = getOrCreateMetric();
      metric.centsSum += Math.abs(centsToTarget);
      metric.claritySum += frame.clarity;
      metric.samples += 1;

      if (holdStartRef.current === null) {
        holdStartRef.current = now;
      }
      const heldMs = now - holdStartRef.current;
      const progress = Math.min(1, heldMs / settings.holdDurationMs);
      setHoldProgress(progress);

      if (heldMs >= settings.holdDurationMs) {
        // Clean note hit!
        metric.hits += 1;
        cleanHitsRef.current += 1;
        holdStartRef.current = null;
        setHoldProgress(0);
        setHitFlashKey((k) => k + 1);
        playSuccessPing(settings.referenceVolume * 0.6);

        const nextIdx = stepIndex + 1;
        if (nextIdx >= lesson.steps.length) {
          void finishLesson();
        } else {
          // If consecutive notes are identical, add slightly longer cooldown so one pluck doesn't skip both
          const nextStepItem = lesson.steps[nextIdx];
          const sameNote =
            nextStepItem.string === currentStep.string &&
            nextStepItem.fret === currentStep.fret;
          cooldownUntilRef.current = now + (sameNote ? 360 : 140);
          setStepIndex(nextIdx);
        }
      }
    } else {
      holdStartRef.current = null;
      setHoldProgress(0);

      // Record wrong note / buzz attempt at most once per 700ms so stats stay meaningful
      if (frame.active && (frame.midi !== null || frame.buzzing) && now - lastWrongMarkRef.current > 700) {
        lastWrongMarkRef.current = now;
        wrongSamplesRef.current += 1;
        const metric = getOrCreateMetric();
        metric.misses += 1;
      }
    }
  }, [
    active,
    lesson,
    currentStep,
    targetFreq,
    frame,
    isTargetMatchedNow,
    centsToTarget,
    settings.holdDurationMs,
    settings.referenceVolume,
    stepIndex,
    finishLesson,
  ]);

  const startPractice = async () => {
    if (!lesson) return;
    if (!connected) {
      onConnect();
    }
    metricsRef.current = new Map();
    cleanHitsRef.current = 0;
    wrongSamplesRef.current = 0;
    holdStartRef.current = null;
    cooldownUntilRef.current = 0;
    sessionStartRef.current = performance.now();
    setStepIndex(0);
    setHoldProgress(0);
    setFinishedSummary(null);
    setActive(true);

    if (recordTakeEnabled && connected && !isRecording) {
      try {
        onStartRecording();
      } catch {
        // ignore if mic still initializing
      }
    }
  };

  const stopPractice = async () => {
    setActive(false);
    setHoldProgress(0);
    holdStartRef.current = null;
    if (isRecording) {
      await onStopRecording();
    }
  };

  const previewLessonAudio = () => {
    if (!lesson) return;
    previewTimersRef.current.forEach((t) => window.clearTimeout(t));
    previewTimersRef.current = [];

    if (isPreviewPlaying) {
      setIsPreviewPlaying(false);
      return;
    }

    setIsPreviewPlaying(true);
    const beatMs = Math.round((60 / Math.max(40, bpm)) * 1000);
    lesson.steps.forEach((step, idx) => {
      const timer = window.setTimeout(() => {
        playFretNote(step.string, step.fret, settings.referenceVolume);
        if (idx === lesson.steps.length - 1) {
          setIsPreviewPlaying(false);
        }
      }, idx * beatMs);
      previewTimersRef.current.push(timer);
    });
  };

  const nextLessonInList = useMemo(() => {
    if (!lesson) return null;
    const idx = lessons.findIndex((l) => l.id === lesson.id);
    return idx >= 0 && idx < lessons.length - 1 ? lessons[idx + 1] : null;
  }, [lessons, lesson]);

  if (!lesson) return null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left sidebar: Lesson picker */}
      <aside className="lg:col-span-4 xl:col-span-3 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(CATEGORY_LABELS) as (LessonCategory | 'all')[]).map((cat) => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-slate-900/70 text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
          {filteredLessons.map((item) => {
            const isSelected = item.id === lesson.id;
            const isDone = completedLessonIds.includes(item.id);
            return (
              <button
                key={item.id}
                onClick={() => setSelectedLessonId(item.id)}
                className={`w-full text-left rounded-2xl border p-3.5 transition cursor-pointer ${
                  isSelected
                    ? 'border-emerald-500/60 bg-emerald-500/10 shadow-lg shadow-emerald-950/30'
                    : 'border-slate-800/90 bg-slate-900/60 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-sm text-white leading-snug">
                    {item.title}
                  </div>
                  {isDone && (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-400 line-clamp-2">{item.subtitle}</p>
                <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500">
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                    {item.steps.length} нот
                  </span>
                  <span>{item.bpm} BPM</span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main trainer workspace */}
      <section className="lg:col-span-8 xl:col-span-9 space-y-4">
        {/* Header & Controls */}
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-xl">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-sky-500/15 border border-sky-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300">
                  {CATEGORY_LABELS[lesson.category]}
                </span>
                <span className="text-xs text-slate-400">{lesson.steps.length} шагов</span>
              </div>
              <h2 className="mt-1.5 text-xl sm:text-2xl font-bold text-white">
                {lesson.title}
              </h2>
              <p className="mt-1 text-sm text-slate-300">{lesson.description}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!active ? (
                <button
                  onClick={startPractice}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/20 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Начать урок
                </button>
              ) : (
                <button
                  onClick={stopPractice}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-500/20 border border-rose-500/40 px-4 py-2.5 text-sm font-semibold text-rose-200 hover:bg-rose-500/30 cursor-pointer"
                >
                  <Square className="w-4 h-4 fill-current" />
                  Остановить
                </button>
              )}

              <button
                onClick={previewLessonAudio}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/90 px-3.5 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                <Volume2 className="w-4 h-4 text-sky-400" />
                {isPreviewPlaying ? 'Стоп' : 'Послушать'}
              </button>
            </div>
          </div>

          {/* Mode + BPM + Record Take strip */}
          <div className="mt-4 flex flex-wrap items-center gap-3 pt-3 border-t border-slate-800/80 text-xs">
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
              <button
                onClick={() => setMode('wait')}
                className={`rounded-lg px-3 py-1.5 font-medium transition cursor-pointer ${
                  mode === 'wait'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Режим ожидания (для новичков)
              </button>
              <button
                onClick={() => setMode('metronome')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition cursor-pointer ${
                  mode === 'metronome'
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Timer className="w-3.5 h-3.5" />
                С метрономом
              </button>
            </div>

            {/* BPM control */}
            <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5">
              <span className="text-slate-400">Темп:</span>
              <input
                type="range"
                min={40}
                max={140}
                value={bpm}
                onChange={(e) => setBpm(Number(e.target.value))}
                className="w-24 accent-emerald-400"
              />
              <span className="font-mono font-bold text-white w-14">{bpm} BPM</span>
              {active && mode === 'metronome' && (
                <div className="flex gap-1 ml-1">
                  {[1, 2, 3, 4].map((b) => (
                    <span
                      key={b}
                      className={`h-2 w-2 rounded-full transition ${
                        metronomeBeat === b
                          ? b === 1
                            ? 'bg-amber-400 scale-125'
                            : 'bg-sky-400 scale-110'
                          : 'bg-slate-700'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Record take checkbox */}
            <label className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={recordTakeEnabled}
                onChange={(e) => setRecordTakeEnabled(e.target.checked)}
                disabled={active}
                className="accent-rose-500"
              />
              <CircleDot
                className={`w-3.5 h-3.5 ${
                  isRecording ? 'text-rose-500 animate-pulse' : 'text-rose-400'
                }`}
              />
              <span className="text-slate-200">
                {isRecording ? 'Идёт запись дубля...' : 'Записать дубль на сервер'}
              </span>
            </label>
          </div>
        </div>

        {/* Live instruction banner for current step */}
        {currentStep && !finishedSummary && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/75 px-4 py-3">
            <div className="flex items-center gap-3">
              <div
                className="flex h-11 w-11 items-center justify-center rounded-xl text-lg font-black text-slate-950 shadow-lg"
                style={{ backgroundColor: FINGER_INFO[currentStep.finger].color }}
              >
                {FINGER_INFO[currentStep.finger].short}
              </div>
              <div>
                <div className="text-sm font-bold text-white">
                  Струна {currentStep.string} •{' '}
                  {currentStep.fret === 0
                    ? 'Открытая струна'
                    : `${currentStep.fret}-й лад`}{' '}
                  <span className="text-emerald-400">
                    ({fretToNoteName(currentStep.string, currentStep.fret)})
                  </span>
                </div>
                <div className="text-xs text-slate-400">
                  Палец левой руки: <strong className="text-slate-200">{FINGER_INFO[currentStep.finger].name}</strong>
                  {currentStep.label ? ` • ${currentStep.label}` : ''}
                </div>
              </div>
            </div>

            {/* Real-time feedback pill */}
            <div className="text-right">
              {!active ? (
                <span className="text-xs text-slate-400">
                  Нажмите «Начать урок» или кликните по ладу, чтобы послушать ноту
                </span>
              ) : isTargetMatchedNow ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300 border border-emerald-500/40">
                  <Sparkles className="w-3.5 h-3.5" />
                  Отлично! Держите ровно...
                </span>
              ) : frame.buzzing ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-1 text-xs font-semibold text-amber-300 border border-amber-500/40">
                  Дребезг — прижмите струну ближе к порожку лада
                </span>
              ) : centsToTarget !== null && frame.midi !== null ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-3 py-1 text-xs font-semibold text-rose-300 border border-rose-500/30">
                  Звучит {frame.noteName} ({centsToTarget < 0 ? 'ниже цели ↑' : 'выше цели ↓'})
                </span>
              ) : (
                <span className="text-xs text-sky-300">
                  Жду ноту {fretToNoteName(currentStep.string, currentStep.fret)}...
                </span>
              )}
            </div>
          </div>
        )}

        {/* Animated Interactive Fretboard */}
        <Fretboard
          fretCount={12}
          targetStep={!finishedSummary ? currentStep : null}
          nextStep={!finishedSummary ? nextStep : null}
          detectedPosition={detectedPosition}
          isMatched={isTargetMatchedNow}
          isBuzzing={frame.buzzing}
          holdProgress={holdProgress}
          signalRms={frame.rms}
          hitFlashKey={hitFlashKey}
          leftHanded={settings.leftHanded}
          showNoteNames={settings.showNoteNames}
          previewVolume={settings.referenceVolume}
        />

        {/* Note sequence timeline */}
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/65 p-3">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>
              Ход упражнения: {Math.min(stepIndex + (finishedSummary ? 1 : 0), lesson.steps.length)} /{' '}
              {lesson.steps.length}
            </span>
            <div className="flex flex-wrap gap-2">
              {([0, 1, 2, 3, 4] as const).map((f) => (
                <span key={f} className="inline-flex items-center gap-1 text-[11px]">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: FINGER_INFO[f].color }}
                  />
                  {f === 0 ? 'Откр.' : `${f} п.`}
                </span>
              ))}
            </div>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {lesson.steps.map((st, idx) => {
              const isPast = finishedSummary !== null || idx < stepIndex;
              const isCurr = !finishedSummary && idx === stepIndex;
              return (
                <button
                  key={idx}
                  onClick={() => {
                    playFretNote(st.string, st.fret, settings.referenceVolume);
                    if (!active) setStepIndex(idx);
                  }}
                  className={`shrink-0 rounded-xl border px-2.5 py-1.5 text-center transition cursor-pointer min-w-[54px] ${
                    isCurr
                      ? 'border-emerald-400 bg-emerald-500/20 text-white scale-105'
                      : isPast
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="text-[11px] font-bold">
                    {fretToNoteName(st.string, st.fret)}
                  </div>
                  <div className="text-[10px] opacity-75">
                    S{st.string}•L{st.fret}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Finished Summary Card */}
        {finishedSummary && (
          <div className="rounded-3xl border border-emerald-500/40 bg-emerald-950/30 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xl font-bold text-emerald-300">
                  🎉 Урок пройден! Результат сохранён
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Время: {finishedSummary.durationSec} сек
                  {finishedSummary.recordingSaved
                    ? ' • Аудиозапись дубля сохранена в «Прогресс и записи»'
                    : ''}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={startPractice}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Пройти ещё раз
                </button>
                {nextLessonInList && (
                  <button
                    onClick={() => setSelectedLessonId(nextLessonInList.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                  >
                    Следующий урок
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-2xl bg-slate-900/80 p-3 text-center">
                <div className="text-2xl font-black text-emerald-400">
                  {finishedSummary.accuracy}%
                </div>
                <div className="text-xs text-slate-400">Точность</div>
              </div>
              <div className="rounded-2xl bg-slate-900/80 p-3 text-center">
                <div className="text-2xl font-black text-sky-400">
                  {Math.round(finishedSummary.avgClarity * 100)}%
                </div>
                <div className="text-xs text-slate-400">Чистота звука</div>
              </div>
              <div className="rounded-2xl bg-slate-900/80 p-3 text-center">
                <div className="text-2xl font-black text-amber-300">
                  ±{finishedSummary.avgCentsOff}c
                </div>
                <div className="text-xs text-slate-400">Отклонение строя</div>
              </div>
            </div>

            {finishedSummary.problemNotes.length > 0 && (
              <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3.5 text-xs text-amber-100">
                <div className="font-bold text-amber-300 mb-1.5">
                  Над чем стоит поработать:
                </div>
                <ul className="space-y-1">
                  {finishedSummary.problemNotes.map((pn) => (
                    <li key={`${pn.string}:${pn.fret}`}>
                      • Струна {pn.string}, лад {pn.fret} ({pn.noteName}) — чистота{' '}
                      {Math.round(pn.avgClarity * 100)}%, промахов: {pn.misses}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Teacher Tips */}
        {lesson.tips.length > 0 && (
          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300 mb-2">
              <Lightbulb className="w-4 h-4" />
              Советы учителя
            </div>
            <ul className="space-y-1.5 text-sm text-slate-300">
              {lesson.tips.map((tip, i) => (
                <li key={i}>• {tip}</li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
};
