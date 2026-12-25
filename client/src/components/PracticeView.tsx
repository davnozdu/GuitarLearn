import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  RotateCcw,
  Volume2,
  CheckCircle2,
  CircleDot,
  Square,
  Timer,
  Lightbulb,
  ChevronRight,
  Repeat,
  GraduationCap,
  VolumeX,
  Megaphone,
  ArrowRight,
  Sparkles,
  Loader2,
  Brain,
  Maximize2,
  Minimize2,
  Drum,
  ListMusic,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Music2,
  Flame,
  Star,
  Radio,
  Camera,
} from 'lucide-react';
import type {
  AiAnalysisResponse,
  Lesson,
  LessonCategory,
  NoteAttemptStat,
  ProgressStats,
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
import {
  buildDailyMentorPlan,
  evaluateLiveMentorFeedback,
} from '../audio/mentorEngine';
import {
  INSTRUMENT_PRESETS,
  getRightHandHint,
} from '../audio/instrumentPresets';
import {
  describeStepShort,
  isVoiceSupported,
  speakStepInstruction,
  stopVoiceCoach,
} from '../audio/voiceCoach';
import { MissDetector, NoteGate, silenceFrame } from '../audio/noteGate';
import { getEffectiveTuning } from '../audio/effectiveTuning';
import { revealOnSmallScreen } from '../useDevice';
import { playFretNote, playSuccessPing } from '../audio/synth';
import {
  DRUM_PATTERNS,
  GrooveBackingPlayer,
  type DrumPatternId,
} from '../audio/drumGrooves';
import {
  detectBackingProgressionForLesson,
  triggerBackingBandBeat,
} from '../audio/backingTrack';
import { Fretboard } from './Fretboard';
import { PickOtherButton } from './PickOtherButton';
import { TabHighway } from './TabHighway';
import { StaffHighway } from './StaffNotation';
import { LeftHandGuide } from './LeftHandGuide';
import { HandMonitorPip } from './HandMonitorPip';
import { api } from '../api/client';

interface PracticeViewProps {
  lessons: Lesson[];
  stats: ProgressStats | null;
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
  onNavigateTab: (tab: 'tuner' | 'lessons' | 'speed' | 'chords') => void;
  onBeforeStart?: (proceed: () => void) => void;
  onUpdateSettings?: (patch: Partial<UserSettings>) => void;
}

const CATEGORY_LABELS: Record<LessonCategory | 'all', string> = {
  all: 'Все',
  basics: 'Основы',
  warmup: 'Разминка',
  speed: 'Скорость',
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
  stats,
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
  onNavigateTab,
  onBeforeStart,
  onUpdateSettings,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<LessonCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLessonId, setSelectedLessonId] = useState<string>(
    initialLessonId || lessons[0]?.id || ''
  );

  // Открыть запрошенный урок один раз: список уроков пересоздаётся после каждого сохранения,
  // и повторное применение возвращало бы ученика к старому уроку
  const appliedInitialIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialLessonId || appliedInitialIdRef.current === initialLessonId) return;
    if (lessons.some((l) => l.id === initialLessonId)) {
      appliedInitialIdRef.current = initialLessonId;
      setSelectedLessonId(initialLessonId);
    }
  }, [initialLessonId, lessons]);

  const lesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) ?? lessons[0],
    [lessons, selectedLessonId]
  );

  const preset = INSTRUMENT_PRESETS[settings.guitarType];
  const tuning = getEffectiveTuning(settings);

  const filteredLessons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = lessons.filter((l) => {
      if (categoryFilter !== 'all' && l.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        l.title.toLowerCase().includes(q) ||
        l.subtitle.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      const aMatch = a.recommendedFor?.includes(settings.guitarType) ? 1 : 0;
      const bMatch = b.recommendedFor?.includes(settings.guitarType) ? 1 : 0;
      return bMatch - aMatch;
    });
  }, [lessons, categoryFilter, searchQuery, settings.guitarType]);

  const [mode, setMode] = useState<'wait' | 'metronome'>('wait');
  const [bpm, setBpm] = useState<number>(lesson?.bpm ?? settings.defaultBpm);
  const [speedScale, setSpeedScale] = useState<number>(1); // 0.5, 0.75, 1, 1.15
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopStart, setLoopStart] = useState(0);
  const [loopEnd, setLoopEnd] = useState(0);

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
  const [showMentorPlan, setShowMentorPlan] = useState<boolean>(() => {
    try {
      return localStorage.getItem('guitarlearn_hide_plan') !== '1';
    } catch {
      return true;
    }
  });
  const [optionsDrawerOpen, setOptionsDrawerOpen] = useState(false);
  const [voiceGuideEnabled, setVoiceGuideEnabled] = useState(false);
  const [showTabHighway, setShowTabHighway] = useState(true);
  const [zenMode, setZenMode] = useState(false);
  const [groovePattern, setGroovePattern] = useState<DrumPatternId>('click');
  const [backingBandEnabled, setBackingBandEnabled] = useState(false);
  const [handCameraEnabled, setHandCameraEnabled] = useState(false);
  const [adaptiveTempoEnabled, setAdaptiveTempoEnabled] = useState(true);
  const [adaptiveNotice, setAdaptiveNotice] = useState<string | null>(null);
  const [comboCount, setComboCount] = useState(0);
  const [bestComboInTake, setBestComboInTake] = useState(0);
  const consecutiveMissesOnStepRef = useRef<number>(0);
  const preSlowdownScaleRef = useRef<number | null>(null);
  /** 0 = off, 1 = 100% visible (pass 1), 2 = ghost 30% (pass 2), 3 = blind until pause >3s or wrong note */
  const [memoryStage, setMemoryStage] = useState<0 | 1 | 2 | 3>(0);
  const [memoryRescue, setMemoryRescue] = useState(false);
  const [sessionAiReport, setSessionAiReport] = useState<AiAnalysisResponse | null>(null);
  const [sessionAiLoading, setSessionAiLoading] = useState(false);
  const [sessionAiError, setSessionAiError] = useState<string | null>(null);

  const groovePlayerRef = useRef<GrooveBackingPlayer | null>(null);
  const backingBarRef = useRef<number>(0);
  const backingEnabledRef = useRef<boolean>(false);
  const backingVolumeRef = useRef<number>(settings.metronomeVolume);

  const holdStartRef = useRef<number | null>(null);
  const cooldownUntilRef = useRef<number>(0);
  const sessionStartRef = useRef<number>(0);
  const metricsRef = useRef<Map<string, RunningNoteMetric>>(new Map());
  const cleanHitsRef = useRef<number>(0);
  const wrongSamplesRef = useRef<number>(0);
  const noteGateRef = useRef(new NoteGate());
  const missDetectorRef = useRef(new MissDetector());
  const comboRef = useRef(0);
  /** «Записать дубль» нажали, но микрофон ещё подключается */
  const recordWhenConnectedRef = useRef(false);
  const isRecordingRef = useRef(isRecording);
  isRecordingRef.current = isRecording;
  const stopRecordingRef = useRef(onStopRecording);
  stopRecordingRef.current = onStopRecording;
  const previewTimerRef = useRef<number | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const pickerRef = useRef<HTMLElement | null>(null);
  const previewRunningRef = useRef<boolean>(false);
  const effectiveBpmRef = useRef<number>(lesson?.bpm ?? settings.defaultBpm);
  const refVolRef = useRef<number>(settings.referenceVolume);
  const timbreRef = useRef(preset.synthTimbre);
  const offsetRef = useRef(tuning);

  useEffect(() => {
    if (lesson) {
      previewRunningRef.current = false;
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
        previewTimerRef.current = null;
      }
      setIsPreviewPlaying(false);
      setBpm(lesson.bpm);
      setSpeedScale(1);
      setLoopEnabled(false);
      setLoopStart(0);
      setLoopEnd(Math.max(0, lesson.steps.length - 1));
      setActive(false);
      setStepIndex(0);
      setHoldProgress(0);
      setFinishedSummary(null);
      setSessionAiReport(null);
      setSessionAiError(null);
      recordWhenConnectedRef.current = false;
    }
    // Незаконченный дубль прошлого урока не сохраняем
    return () => {
      if (isRecordingRef.current) void stopRecordingRef.current();
    };
  }, [lesson?.id]);

  useEffect(() => {
    return () => {
      previewRunningRef.current = false;
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
      }
      groovePlayerRef.current?.dispose();
      groovePlayerRef.current = null;
    };
  }, []);

  // Close Zen fullscreen mode on Escape
  useEffect(() => {
    if (!zenMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZenMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zenMode]);

  // Memory Mode Stage 3: if user hesitates > 3 seconds on the same note, fade in rescue hint
  useEffect(() => {
    setMemoryRescue(false);
    if (!active || memoryStage !== 3 || finishedSummary) return;
    const timer = window.setTimeout(() => {
      setMemoryRescue(true);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [active, memoryStage, stepIndex, finishedSummary]);

  const effectiveBpm = Math.max(30, Math.round(bpm * speedScale));
  effectiveBpmRef.current = effectiveBpm;
  refVolRef.current = settings.referenceVolume;
  timbreRef.current = preset.synthTimbre;
  offsetRef.current = tuning;
  backingEnabledRef.current = backingBandEnabled;
  backingVolumeRef.current = settings.metronomeVolume;

  const backingProgression = useMemo(
    () => detectBackingProgressionForLesson(lesson?.steps ?? [], tuning),
    [lesson?.steps, tuning]
  );
  const backingProgressionRef = useRef(backingProgression);
  backingProgressionRef.current = backingProgression;
  const currentStep = lesson?.steps[stepIndex] ?? null;
  const upcomingSteps = useMemo(() => {
    if (!lesson) return [];
    const list = [];
    const endIdx = loopEnabled
      ? Math.min(lesson.steps.length - 1, Math.max(loopStart, loopEnd))
      : lesson.steps.length - 1;
    const startIdx = loopEnabled ? Math.max(0, Math.min(loopStart, endIdx)) : 0;

    for (let offset = 1; offset <= 2; offset++) {
      let idx = stepIndex + offset;
      if (idx > endIdx) {
        if (loopEnabled && endIdx >= startIdx) {
          idx = startIdx + ((idx - startIdx) % (endIdx - startIdx + 1));
        } else {
          break;
        }
      }
      if (lesson.steps[idx]) list.push(lesson.steps[idx]);
    }
    return list;
  }, [lesson, stepIndex, loopEnabled, loopStart, loopEnd]);

  // Speak step prompt automatically when voice coach is enabled
  useEffect(() => {
    if (!active || !voiceGuideEnabled || !currentStep || finishedSummary) {
      return;
    }
    speakStepInstruction(currentStep);
  }, [active, voiceGuideEnabled, stepIndex, currentStep, finishedSummary]);

  useEffect(() => {
    if (!active || !voiceGuideEnabled) {
      stopVoiceCoach();
    }
    return () => stopVoiceCoach();
  }, [active, voiceGuideEnabled]);

  const targetMidi = currentStep
    ? fretToMidi(currentStep.string, currentStep.fret, tuning)
    : null;
  const targetFreq = targetMidi !== null ? midiToFrequency(targetMidi) : null;

  const maxLessonFret = useMemo(
    () => Math.max(12, ...((lesson?.steps ?? []).map((s) => s.fret))),
    [lesson]
  );
  const visibleFretCount = Math.max(preset.fretCount, maxLessonFret);

  const detectedPosition = useMemo(() => {
    if (frame.midi === null) return null;
    return pickBestPositionForMidi(
      frame.midi,
      currentStep,
      visibleFretCount,
      tuning
    );
  }, [frame.midi, currentStep, visibleFretCount, tuning]);

  const centsToTarget = useMemo(() => {
    if (!frame.frequency || !targetFreq) return null;
    return Math.round(centsBetweenFrequencies(frame.frequency, targetFreq));
  }, [frame.frequency, targetFreq]);

  const isPitchMatched =
    centsToTarget !== null &&
    Math.abs(centsToTarget) <= settings.toleranceCents &&
    frame.clarity >= settings.minClarity;
  const isTargetMatchedNow =
    active &&
    targetMidi !== null &&
    (noteGateRef.current.isEcho(frame)
      ? isPitchMatched && noteGateRef.current.allowsLegato(targetMidi, frame.timestamp)
      : isPitchMatched || frame.struckMidi === targetMidi);
  // Эхо прошлой ноты не показываем как «другую струну»
  const mentorFrame =
    active && !isTargetMatchedNow && noteGateRef.current.isEcho(frame) ? silenceFrame(frame) : frame;

  const liveMentor = useMemo(
    () =>
      evaluateLiveMentorFeedback({
        active,
        guitarType: settings.guitarType,
        semitoneOffset: tuning,
        frame: mentorFrame,
        targetStep: currentStep,
        detectedPosition: mentorFrame.midi === null ? null : detectedPosition,
        centsToTarget: mentorFrame.frequency === null ? null : centsToTarget,
        isMatched: isTargetMatchedNow,
        toleranceCents: settings.toleranceCents,
      }),
    [
      active,
      settings.guitarType,
      tuning,
      mentorFrame,
      currentStep,
      detectedPosition,
      centsToTarget,
      isTargetMatchedNow,
      settings.toleranceCents,
    ]
  );

  const dailyPlan = useMemo(
    () => buildDailyMentorPlan(stats, lessons, settings.guitarType),
    [stats, lessons, settings.guitarType]
  );

  const rightHandHint = useMemo(() => {
    if (!currentStep) return null;
    return getRightHandHint(
      settings.guitarType,
      currentStep.string,
      stepIndex,
      currentStep.rightHand
    );
  }, [settings.guitarType, currentStep, stepIndex]);

  const finishLesson = useCallback(async () => {
    if (!lesson) return;
    setActive(false);
    setHoldProgress(0);

    const durationSec = Math.max(
      1,
      Math.round((performance.now() - sessionStartRef.current) / 1000)
    );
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
    const accuracy = Math.max(
      20,
      Math.min(100, rawAccuracy - Math.round(penalty * 0.5))
    );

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
            bpm: effectiveBpm,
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

    // Auto-advance Memory Mode stage (1 -> 2 -> 3) when the pass was clean (>=80%)
    if (memoryStage > 0 && memoryStage < 3 && accuracy >= 80) {
      setMemoryStage((prev) => (prev === 1 ? 2 : prev === 2 ? 3 : prev));
    }

    try {
      await api.createSession({
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        category: lesson.category,
        mode,
        bpm: effectiveBpm,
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
  }, [lesson, effectiveBpm, mode, isRecording, onStopRecording, onSessionSaved, memoryStage]);

  // Start / Stop GrooveBackingPlayer ONLY when active or mode changes (zero glitches when changing speed live!)
  useEffect(() => {
    if (!active || mode !== 'metronome') {
      groovePlayerRef.current?.stop();
      setMetronomeBeat(0);
      return;
    }
    if (!groovePlayerRef.current) {
      backingBarRef.current = 0;
      groovePlayerRef.current = new GrooveBackingPlayer({
        bpm: effectiveBpmRef.current,
        pattern: groovePattern,
        volume: settings.metronomeVolume,
        onBeat: (b) => {
          setMetronomeBeat(b);
          if (b === 1) backingBarRef.current += 1;
          if (backingEnabledRef.current) {
            triggerBackingBandBeat(
              b,
              Math.max(0, backingBarRef.current - 1),
              backingProgressionRef.current,
              backingVolumeRef.current
            );
          }
        },
      });
    } else {
      groovePlayerRef.current.updateConfig({
        bpm: effectiveBpmRef.current,
        pattern: groovePattern,
        volume: settings.metronomeVolume,
      });
    }
    groovePlayerRef.current.start();
    return () => {
      groovePlayerRef.current?.stop();
    };
  }, [active, mode]);

  // Live on-the-fly speed, groove & volume updates WITHOUT stopping playback!
  useEffect(() => {
    groovePlayerRef.current?.updateConfig({
      bpm: effectiveBpm,
      pattern: groovePattern,
      volume: settings.metronomeVolume,
    });
  }, [effectiveBpm, groovePattern, settings.metronomeVolume]);

  // Real-time pitch evaluation loop
  useEffect(() => {
    if (!active || !lesson || !currentStep || !targetFreq) return;
    const now = frame.timestamp || performance.now();
    if (now < cooldownUntilRef.current) return;
    if (noteGateRef.current.isRinging(frame)) return;

    const noteKey = `${currentStep.string}:${currentStep.fret}`;
    const getOrCreateMetric = () => {
      let m = metricsRef.current.get(noteKey);
      if (!m) {
        m = {
          string: currentStep.string,
          fret: currentStep.fret,
          noteName: fretToNoteName(
            currentStep.string,
            currentStep.fret,
            tuning
          ),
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

    if (isTargetMatchedNow) {
      missDetectorRef.current.push(false, now);
      const metric = getOrCreateMetric();
      // Среди звенящих струн точность в центах и чистоту измерить нельзя
      if (isPitchMatched && centsToTarget !== null) {
        metric.centsSum += Math.abs(centsToTarget);
        metric.claritySum += frame.clarity;
        metric.samples += 1;
      }

      if (holdStartRef.current === null) {
        holdStartRef.current = now;
      }
      const heldMs = now - holdStartRef.current;
      const progress = Math.min(1, heldMs / settings.holdDurationMs);
      setHoldProgress(progress);

      if (heldMs >= settings.holdDurationMs) {
        metric.hits += 1;
        cleanHitsRef.current += 1;
        consecutiveMissesOnStepRef.current = 0;
        const combo = (comboRef.current += 1);
        setComboCount(combo);
        setBestComboInTake((b) => Math.max(b, combo));
        // Adaptive Tempo recovery: after 6 clean hits in a row, gently restore previous speed!
        if (adaptiveTempoEnabled && preSlowdownScaleRef.current !== null && combo >= 6) {
          const restored = preSlowdownScaleRef.current;
          preSlowdownScaleRef.current = null;
          setSpeedScale(restored);
          setAdaptiveNotice(
            `Отличная серия (6 чисто подряд)! Темп возвращён обратно на ${Math.round(restored * 100)}% 🚀`
          );
          window.setTimeout(() => setAdaptiveNotice(null), 4000);
        }
        noteGateRef.current.hit(
          fretToMidi(currentStep.string, currentStep.fret, tuning),
          frame.onsetId,
          now
        );
        holdStartRef.current = null;
        setHoldProgress(0);
        setHitFlashKey((k) => k + 1);
        playSuccessPing(settings.referenceVolume * 0.6);

        const effectiveEnd = loopEnabled
          ? Math.min(lesson.steps.length - 1, Math.max(loopStart, loopEnd))
          : lesson.steps.length - 1;
        const effectiveStart = loopEnabled
          ? Math.max(0, Math.min(loopStart, effectiveEnd))
          : 0;

        const nextIdx = stepIndex + 1;
        if (nextIdx > effectiveEnd) {
          if (loopEnabled) {
            cooldownUntilRef.current = now + 260;
            setStepIndex(effectiveStart);
          } else {
            void finishLesson();
          }
        } else {
          cooldownUntilRef.current = now + 90;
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
        wrongSamplesRef.current += 1;
        comboRef.current = 0;
        setComboCount(0);
        consecutiveMissesOnStepRef.current += 1;
        if (
          adaptiveTempoEnabled &&
          consecutiveMissesOnStepRef.current >= 2 &&
          speedScale > 0.5
        ) {
          consecutiveMissesOnStepRef.current = 0;
          if (preSlowdownScaleRef.current === null) {
            preSlowdownScaleRef.current = speedScale;
          }
          const nextScale = speedScale > 1 ? 1 : speedScale > 0.75 ? 0.75 : 0.5;
          setSpeedScale(nextScale);
          setAdaptiveNotice(
            `Сложное место! Адаптивный темп мягко снизил скорость до ${Math.round(
              nextScale * 100
            )}% — пройдите 6 нот чисто, и скорость вернётся.`
          );
        }
        if (memoryStage === 3) {
          setMemoryRescue(true);
        }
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
    isPitchMatched,
    centsToTarget,
    settings.holdDurationMs,
    settings.referenceVolume,
    stepIndex,
    loopEnabled,
    loopStart,
    loopEnd,
    memoryStage,
    adaptiveTempoEnabled,
    speedScale,
    finishLesson,
  ]);

  const runStartPractice = () => {
    if (!lesson) return;
    // Stop live audio preview cleanly if it was playing
    previewRunningRef.current = false;
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    setIsPreviewPlaying(false);
    if (!connected) onConnect();
    metricsRef.current = new Map();
    cleanHitsRef.current = 0;
    wrongSamplesRef.current = 0;
    holdStartRef.current = null;
    cooldownUntilRef.current = 0;
    sessionStartRef.current = performance.now();
    setStepIndex(loopEnabled ? loopStart : 0);
    setHoldProgress(0);
    comboRef.current = 0;
    noteGateRef.current.reset();
    missDetectorRef.current.reset();
    setComboCount(0);
    setBestComboInTake(0);
    setAdaptiveNotice(null);
    consecutiveMissesOnStepRef.current = 0;
    preSlowdownScaleRef.current = null;
    setFinishedSummary(null);
    setSessionAiReport(null);
    setSessionAiError(null);
    setActive(true);

    recordWhenConnectedRef.current = recordTakeEnabled;
  };

  useEffect(() => {
    if (!active || !connected || isRecording || !recordWhenConnectedRef.current) return;
    recordWhenConnectedRef.current = false;
    try {
      onStartRecording();
    } catch (err) {
      console.error('Failed to start recording:', err);
    }
  }, [active, connected, isRecording, onStartRecording]);

  const startPractice = () => {
    if (onBeforeStart) {
      onBeforeStart(runStartPractice);
    } else {
      runStartPractice();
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

  // Dynamic step-by-step preview player: changing speed (50%/75%/100%/115%) takes effect IMMEDIATELY on the next beat!
  const previewLessonAudio = () => {
    if (!lesson) return;

    if (previewRunningRef.current) {
      previewRunningRef.current = false;
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
        previewTimerRef.current = null;
      }
      setIsPreviewPlaying(false);
      return;
    }

    const startIdx = loopEnabled ? loopStart : stepIndex < lesson.steps.length - 1 ? stepIndex : 0;
    const endIdx = loopEnabled
      ? Math.min(lesson.steps.length - 1, Math.max(loopStart, loopEnd))
      : lesson.steps.length - 1;

    previewRunningRef.current = true;
    setIsPreviewPlaying(true);

    const playNext = (idx: number) => {
      if (!previewRunningRef.current || idx > endIdx || !lesson.steps[idx]) {
        previewRunningRef.current = false;
        setIsPreviewPlaying(false);
        return;
      }

      const step = lesson.steps[idx];
      setStepIndex(idx);
      playFretNote(
        step.string,
        step.fret,
        refVolRef.current,
        timbreRef.current,
        offsetRef.current
      );

      const beats = step.beats && step.beats > 0 ? step.beats : 1;
      const beatMs = Math.round((60 / Math.max(30, effectiveBpmRef.current)) * 1000 * beats);
      const nextIdx = idx + 1;
      if (nextIdx > endIdx) {
        if (loopEnabled) {
          previewTimerRef.current = window.setTimeout(() => playNext(startIdx), beatMs);
        } else {
          previewTimerRef.current = window.setTimeout(() => {
            previewRunningRef.current = false;
            setIsPreviewPlaying(false);
          }, beatMs);
        }
      } else {
        previewTimerRef.current = window.setTimeout(() => playNext(nextIdx), beatMs);
      }
    };

    playNext(startIdx);
  };

  const nextLessonInList = useMemo(() => {
    if (!lesson) return null;
    const idx = lessons.findIndex((l) => l.id === lesson.id);
    return idx >= 0 && idx < lessons.length - 1 ? lessons[idx + 1] : null;
  }, [lessons, lesson]);

  if (!lesson) return null;

  const effectiveHintOpacity =
    memoryStage === 2 ? 0.32 : memoryStage === 3 && memoryRescue ? 0.72 : 1;
  const effectiveHideGuide = memoryStage === 3 && !memoryRescue && active;

  const cycleMemoryStage = () => {
    setMemoryStage((prev) => ((prev + 1) % 4) as 0 | 1 | 2 | 3);
  };

  const memoryLabel =
    memoryStage === 0
      ? 'Память: ВЫКЛ'
      : memoryStage === 1
        ? 'Память 1/3 (100%)'
        : memoryStage === 2
          ? 'Память 2/3 (призрак)'
          : 'Память 3/3 (слепой)';

  const handleSelectTabStep = (idx: number) => {
    const st = lesson.steps[idx];
    if (!st) return;
    playFretNote(
      st.string,
      st.fret,
      settings.referenceVolume,
      preset.synthTimbre,
      tuning
    );
    if (!active) setStepIndex(idx);
  };

  return (
    <div className="space-y-4">
      {/* Fullscreen Zen / Music Stand Overlay («Режим пюпитра») */}
      {zenMode && (
        <div className="zen fixed inset-0 z-50 bg-slate-950/98 backdrop-blur-xl flex flex-col justify-between safe-pad overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-3 min-w-0">
              <h2 className="text-lg sm:text-xl font-black text-white truncate">
                {lesson.title}
              </h2>
              <span className="rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-1 text-xs font-mono text-emerald-300 shrink-0">
                {stepIndex + 1} / {lesson.steps.length}
              </span>
              <span className="hidden sm:inline rounded-lg bg-slate-900 border border-slate-800 px-2.5 py-1 text-xs font-mono text-amber-300 shrink-0">
                {effectiveBpm} BPM
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!active ? (
                <button
                  onClick={startPractice}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Старт
                </button>
              ) : (
                <button
                  onClick={stopPractice}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 border border-rose-500/40 px-4 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/30 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Стоп
                </button>
              )}

              <button
                onClick={cycleMemoryStage}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                  memoryStage > 0
                    ? 'border-purple-400/50 bg-purple-500/20 text-purple-200'
                    : 'border-slate-800 bg-slate-900 text-slate-300'
                }`}
              >
                <Brain className="w-3.5 h-3.5" />
                {memoryLabel}
              </button>

              {mode === 'metronome' && (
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
              )}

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
            {currentStep && !finishedSummary && (
              <div className="zen-extra flex flex-wrap items-center justify-between gap-3">
                <div
                  className={`flex-1 min-w-[260px] flex items-center gap-3 rounded-2xl border px-4 py-3 ${
                    liveMentor.tone === 'good'
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : liveMentor.tone === 'warn'
                        ? 'border-amber-500/40 bg-amber-500/10'
                        : liveMentor.tone === 'error'
                          ? 'border-rose-500/40 bg-rose-500/10'
                          : 'border-slate-800 bg-slate-900/75'
                  }`}
                >
                  <div
                    className="flex h-11 w-11 items-center justify-center rounded-xl text-lg font-black text-slate-950 shrink-0"
                    style={{ backgroundColor: FINGER_INFO[currentStep.finger].color }}
                  >
                    {FINGER_INFO[currentStep.finger].short}
                  </div>
                  <div>
                    <div className="text-base font-bold text-white">{liveMentor.headline}</div>
                    <div className="text-xs text-slate-300">
                      {liveMentor.detail}
                      {rightHandHint && (
                        <span className="ml-2 text-sky-300 font-semibold">
                          • Правая: {rightHandHint.badge}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {!effectiveHideGuide && (
                  <LeftHandGuide
                    activeFinger={currentStep.finger}
                    nextFinger={upcomingSteps[0]?.finger ?? null}
                    leftHanded={settings.leftHanded}
                    compact
                  />
                )}
              </div>
            )}

            {settings.showStaffNotation && (
              <div className="zen-extra">
                <StaffHighway
                  steps={lesson.steps}
                  stepIndex={stepIndex}
                  active={active || isPreviewPlaying}
                  isMatched={isTargetMatchedNow}
                  semitoneOffset={tuning}
                  hintOpacity={effectiveHintOpacity}
                  hideHints={effectiveHideGuide}
                  onSelectStep={handleSelectTabStep}
                />
              </div>
            )}

            <TabHighway
              steps={lesson.steps}
              stepIndex={stepIndex}
              active={active || isPreviewPlaying}
              isMatched={isTargetMatchedNow}
              holdProgress={holdProgress}
              semitoneOffset={tuning}
              loopRange={loopEnabled ? [loopStart, loopEnd] : null}
              hintOpacity={effectiveHintOpacity}
              hideHints={effectiveHideGuide}
              onSelectStep={handleSelectTabStep}
            />

            <Fretboard
              fretCount={visibleFretCount}
              targetStep={!finishedSummary ? currentStep : null}
              upcomingSteps={!finishedSummary ? upcomingSteps : []}
              detectedPosition={detectedPosition}
              detectedNoteName={frame.noteName}
              centsToTarget={centsToTarget}
              isMatched={isTargetMatchedNow}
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
              hintOpacity={effectiveHintOpacity}
              hideGuide={effectiveHideGuide}
            />
          </div>

          <div className="zen-extra text-center text-xs text-slate-500">
            Режим пюпитра • Сыграно нот: {stepIndex} из {lesson.steps.length} • Нажмите Esc для выхода
          </div>
        </div>
      )}

      {/* Personal Daily Mentor Plan Banner (collapsible & remembered) */}
      {!active && (
        showMentorPlan ? (
          <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-r from-emerald-950/50 via-slate-900/80 to-sky-950/40 p-3.5 sm:p-4">
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-emerald-400" />
                <span className="text-xs sm:text-sm font-bold text-white">
                  План наставника на сегодня
                </span>
              </div>
              <button
                onClick={() => {
                  setShowMentorPlan(false);
                  try {
                    localStorage.setItem('guitarlearn_hide_plan', '1');
                  } catch {
                    // ignore
                  }
                }}
                className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                Свернуть
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {dailyPlan.map((task) => (
                <button
                  key={task.step}
                  onClick={() => {
                    if (task.actionTab === 'lessons' && task.lessonId) {
                      setSelectedLessonId(task.lessonId);
                      revealOnSmallScreen(stageRef.current);
                    } else {
                      onNavigateTab(task.actionTab);
                    }
                  }}
                  className="text-left rounded-xl border border-slate-800/90 bg-slate-950/65 p-2.5 hover:border-emerald-500/40 transition cursor-pointer"
                >
                  <div className="text-[11px] font-bold text-emerald-400">{task.step}</div>
                  <div className="text-xs font-bold text-white mt-0.5">{task.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                    {task.reason}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex justify-end">
            <button
              onClick={() => {
                setShowMentorPlan(true);
                try {
                  localStorage.removeItem('guitarlearn_hide_plan');
                } catch {
                  // ignore
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:border-emerald-500/40 transition cursor-pointer"
            >
              <GraduationCap className="w-3.5 h-3.5" />
              Показать план наставника на сегодня
            </button>
          </div>
        )
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left sidebar: Lesson picker */}
        <aside ref={pickerRef} className="order-last lg:order-none lg:col-span-4 xl:col-span-3 space-y-3 scroll-mt-32">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск урока или песни..."
            className="w-full rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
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

          <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
            {filteredLessons.map((item) => {
              const isSelected = item.id === lesson.id;
              const isDone = completedLessonIds.includes(item.id);
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setSelectedLessonId(item.id);
                    revealOnSmallScreen(stageRef.current);
                  }}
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
        <section ref={stageRef} className="min-w-0 lg:col-span-8 xl:col-span-9 space-y-4 scroll-mt-32">
          {/* Header & Controls */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-xl">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-sky-500/15 border border-sky-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300">
                    {CATEGORY_LABELS[lesson.category]}
                  </span>
                  <span className="text-xs text-slate-400">{lesson.steps.length} шагов</span>
                  <PickOtherButton label="Другой урок" targetRef={pickerRef} />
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

                <button
                  onClick={() => setHandCameraEnabled((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition cursor-pointer ${
                    handCameraEnabled
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-slate-800/90 text-slate-200 hover:bg-slate-700'
                  }`}
                  title="Автоматически проверяет постановку пальцев и запястья через камеру прямо во время игры"
                >
                  <Camera className="w-4 h-4 text-emerald-400" />
                  <span className="hidden sm:inline">Руки</span>
                </button>

                <button
                  onClick={() => setZenMode(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/90 px-3.5 py-2.5 text-sm font-medium text-emerald-300 hover:bg-slate-700 cursor-pointer"
                  title="Развернуть только табулатуру и гриф на весь экран (удобно на пюпитре или планшете)"
                >
                  <Maximize2 className="w-4 h-4" />
                  Пюпитр
                </button>
              </div>
            </div>

            {/* Clean 2-tier toolbar: Primary (Mode + Speed + Options toggle) and collapsible Secondary options */}
            <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
                    <button
                      onClick={() => setMode('wait')}
                      className={`rounded-lg px-3 py-1.5 font-medium transition cursor-pointer ${
                        mode === 'wait'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Режим ожидания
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

                  {/* Drum Groove + Live Backing Band when Metronome mode is active */}
                  {mode === 'metronome' && (
                    <>
                      <div className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5">
                        <Drum className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                        <select
                          value={groovePattern}
                          onChange={(e) => setGroovePattern(e.target.value as DrumPatternId)}
                          className="bg-transparent text-xs font-semibold text-sky-200 focus:outline-none cursor-pointer"
                          title="Барабанный ритм-аккомпанемент вместо простого клика"
                        >
                          {DRUM_PATTERNS.map((p) => (
                            <option key={p.id} value={p.id} className="bg-slate-900 text-slate-100">
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        onClick={() => setBackingBandEnabled((v) => !v)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-semibold cursor-pointer transition ${
                          backingBandEnabled
                            ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-200'
                            : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                        }`}
                        title={`Фоновый аккомпанемент бас + клавиши (${backingProgression.name}) — ощущение игры в группе!`}
                      >
                        <Radio className="w-3.5 h-3.5" />
                        Минусовка {backingBandEnabled ? 'ВКЛ' : ''}
                      </button>
                    </>
                  )}

                  {/* Speed slowdown pills (50% / 75% / 100% / 115%) */}
                  <div className="inline-flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
                    {[0.5, 0.75, 1, 1.15].map((sc) => (
                      <button
                        key={sc}
                        onClick={() => setSpeedScale(sc)}
                        className={`rounded-lg px-2 py-1 font-mono font-semibold cursor-pointer ${
                          speedScale === sc
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {Math.round(sc * 100)}%
                      </button>
                    ))}
                    <span className="px-2 font-mono font-bold text-white">
                      {effectiveBpm} BPM
                    </span>
                    {active && mode === 'metronome' && (
                      <div className="flex gap-1 pr-1.5">
                        {[1, 2, 3, 4].map((b) => (
                          <span
                            key={b}
                            className={`h-2 w-2 rounded-full transition ${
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
                </div>

                {/* Secondary options drawer toggle (keeps main controls crisp!) */}
                {(() => {
                  const activeExtraCount =
                    (memoryStage > 0 ? 1 : 0) +
                    (loopEnabled ? 1 : 0) +
                    (voiceGuideEnabled ? 1 : 0) +
                    (recordTakeEnabled ? 1 : 0);
                  return (
                    <button
                      onClick={() => setOptionsDrawerOpen((o) => !o)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-semibold transition cursor-pointer ${
                        optionsDrawerOpen || activeExtraCount > 0
                          ? 'border-purple-400/45 bg-purple-500/15 text-purple-200'
                          : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Опции</span>
                      {activeExtraCount > 0 && (
                        <span className="rounded-md bg-purple-400/25 px-1.5 py-0.5 text-[10px] font-black text-purple-100">
                          {activeExtraCount}
                        </span>
                      )}
                      {optionsDrawerOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  );
                })()}
              </div>

              {/* Collapsible Trainer Options Row */}
              {optionsDrawerOpen && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800/90 bg-slate-950/70 p-2.5">
                  <button
                    onClick={() => setShowTabHighway((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold cursor-pointer transition ${
                      showTabHighway
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <ListMusic className="w-3.5 h-3.5" />
                    Табулатура: {showTabHighway ? 'ВКЛ' : 'ВЫКЛ'}
                  </button>

                  {onUpdateSettings && (
                    <button
                      onClick={() =>
                        onUpdateSettings({
                          showStaffNotation: !settings.showStaffNotation,
                        })
                      }
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold cursor-pointer transition ${
                        settings.showStaffNotation
                          ? 'border-sky-500/45 bg-sky-500/15 text-sky-200'
                          : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                      }`}
                      title="Выводить классические ноты на скрипичном стане над табулатурой"
                    >
                      <Music2 className="w-3.5 h-3.5" />
                      Нотный стан: {settings.showStaffNotation ? 'ВКЛ' : 'ВЫКЛ'}
                    </button>
                  )}

                  <button
                    onClick={cycleMemoryStage}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold cursor-pointer transition ${
                      memoryStage > 0
                        ? 'border-purple-400/50 bg-purple-500/20 text-purple-200'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                    title="Постепенно скрывает подсказки (100% → призрак → слепой режим)"
                  >
                    <Brain className="w-3.5 h-3.5" />
                    {memoryLabel}
                  </button>

                  <button
                    onClick={() => {
                      const next = !loopEnabled;
                      setLoopEnabled(next);
                      if (next) {
                        setLoopStart(stepIndex);
                        setLoopEnd(Math.min(lesson.steps.length - 1, stepIndex + 5));
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold cursor-pointer ${
                      loopEnabled
                        ? 'border-purple-400/50 bg-purple-500/20 text-purple-200'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    Петля A–B {loopEnabled ? `(${loopStart + 1}–${loopEnd + 1})` : ''}
                  </button>

                  {isVoiceSupported() && (
                    <button
                      onClick={() => setVoiceGuideEnabled((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold cursor-pointer ${
                        voiceGuideEnabled
                          ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                          : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {voiceGuideEnabled ? (
                        <Megaphone className="w-3.5 h-3.5" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" />
                      )}
                      Голос: {voiceGuideEnabled ? 'ВКЛ' : 'ВЫКЛ'}
                    </button>
                  )}

                  <button
                    onClick={() => setAdaptiveTempoEnabled((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold cursor-pointer transition ${
                      adaptiveTempoEnabled
                        ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                    title="Автоматически снижает скорость на сложных местах и возвращает её после 6 чистых нот подряд"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Адаптивный темп: {adaptiveTempoEnabled ? 'ВКЛ' : 'ВЫКЛ'}
                  </button>

                  <label className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 cursor-pointer select-none">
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
                      {isRecording ? 'Идёт запись...' : 'Записать дубль'}
                    </span>
                  </label>
                </div>
              )}
            </div>

            {/* A-B Loop Range Sliders */}
            {loopEnabled && (
              <div className="mt-3 flex flex-wrap items-center gap-4 rounded-xl border border-purple-500/30 bg-purple-500/10 px-3.5 py-2 text-xs text-purple-100">
                <span className="font-semibold">Фрагмент петли:</span>
                <label className="flex items-center gap-2">
                  От ноты A:
                  <input
                    type="number"
                    min={1}
                    max={lesson.steps.length}
                    value={loopStart + 1}
                    onChange={(e) => {
                      const v = Math.max(0, Math.min(lesson.steps.length - 1, Number(e.target.value) - 1));
                      setLoopStart(v);
                      if (v > loopEnd) setLoopEnd(v);
                    }}
                    className="w-14 rounded bg-slate-950 border border-purple-500/40 px-2 py-0.5 text-center font-bold"
                  />
                </label>
                <label className="flex items-center gap-2">
                  До ноты B:
                  <input
                    type="number"
                    min={1}
                    max={lesson.steps.length}
                    value={loopEnd + 1}
                    onChange={(e) => {
                      const v = Math.max(0, Math.min(lesson.steps.length - 1, Number(e.target.value) - 1));
                      setLoopEnd(v);
                      if (v < loopStart) setLoopStart(v);
                    }}
                    className="w-14 rounded bg-slate-950 border border-purple-500/40 px-2 py-0.5 text-center font-bold"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Adaptive Tempo Smart Banner */}
          {adaptiveNotice && (
            <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
                <span>{adaptiveNotice}</span>
              </div>
              {!loopEnabled && lesson.steps.length >= 4 && (
                <button
                  onClick={() => {
                    const start = Math.max(0, stepIndex - 1);
                    const end = Math.min(lesson.steps.length - 1, start + 3);
                    setLoopStart(start);
                    setLoopEnd(end);
                    setLoopEnabled(true);
                  }}
                  className="rounded-lg border border-amber-400/45 bg-amber-400/20 px-2.5 py-1 font-bold text-amber-200 hover:bg-amber-400/30 cursor-pointer"
                >
                  Зациклить эти 4 ноты (A–B)
                </button>
              )}
            </div>
          )}

          {/* Real-time On-Device Automatic Hand & Finger Monitor (PiP Camera) */}
          <HandMonitorPip
            enabled={handCameraEnabled}
            frame={frame}
            micConnected={connected}
            settings={settings}
            onClose={() => setHandCameraEnabled(false)}
          />

          {/* Real-time Smart Mentor Feedback Banner + Visual Left-Hand Guide */}
          {currentStep && !finishedSummary && (
            <div className="flex flex-col md:flex-row items-stretch gap-3">
              <div
                className={`flex-1 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 transition ${
                  liveMentor.tone === 'good'
                    ? 'border-emerald-500/40 bg-emerald-500/10'
                    : liveMentor.tone === 'warn'
                      ? 'border-amber-500/40 bg-amber-500/10'
                      : liveMentor.tone === 'error'
                        ? 'border-rose-500/40 bg-rose-500/10'
                        : 'border-slate-800 bg-slate-900/75'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-11 w-11 items-center justify-center rounded-xl text-lg font-black text-slate-950 shadow-lg shrink-0"
                    style={{ backgroundColor: FINGER_INFO[currentStep.finger].color }}
                  >
                    {effectiveHideGuide ? '?' : FINGER_INFO[currentStep.finger].short}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white">
                      {effectiveHideGuide ? 'Сыграйте следующую ноту по памяти' : liveMentor.headline}
                    </div>
                    <div className="text-xs text-slate-300">
                      {effectiveHideGuide
                        ? 'Если забудете — подождите 3 секунды, подсказка мягко проявится сама.'
                        : liveMentor.detail}
                    </div>
                  </div>
                </div>

                {!effectiveHideGuide && (
                  <div className="flex items-center gap-3">
                    {active && comboCount >= 3 && (
                      <div className="inline-flex items-center gap-1 rounded-xl border border-amber-400/50 bg-amber-500/20 px-3 py-1.5 text-sm font-black text-amber-300 animate-pulse">
                        <Flame className="w-4 h-4" />
                        x{comboCount}
                      </div>
                    )}
                    <div className="text-xs text-right text-slate-400">
                      <div>
                        Струна <strong className="text-white">{currentStep.string}</strong> •{' '}
                        {currentStep.fret === 0 ? 'открытая' : `${currentStep.fret}-й лад`}
                      </div>
                      {rightHandHint && (
                        <div className="text-sky-300 font-semibold">
                          Правая: {rightHandHint.badge}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {!effectiveHideGuide && (
                <LeftHandGuide
                  activeFinger={currentStep.finger}
                  nextFinger={upcomingSteps[0]?.finger ?? null}
                  leftHanded={settings.leftHanded}
                />
              )}
            </div>
          )}

          {/* Lookahead 3-Step Strip: Сейчас -> Далее -> Потом */}
          {currentStep && !finishedSummary && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 flex items-center gap-2.5">
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-sm font-black text-slate-950 shrink-0"
                  style={{ backgroundColor: FINGER_INFO[currentStep.finger].color }}
                >
                  {FINGER_INFO[currentStep.finger].short}
                </span>
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    Сейчас нажать
                  </div>
                  <div className="text-xs font-bold text-white truncate">
                    {describeStepShort(currentStep, tuning)}
                  </div>
                </div>
              </div>

              {upcomingSteps[0] ? (
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 flex items-center gap-2.5">
                  <ArrowRight className="w-4 h-4 text-sky-400 shrink-0" />
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-xs font-black text-slate-950 shrink-0 opacity-90"
                    style={{ backgroundColor: FINGER_INFO[upcomingSteps[0].finger].color }}
                  >
                    {FINGER_INFO[upcomingSteps[0].finger].short}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
                      Далее (+1)
                    </div>
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {describeStepShort(upcomingSteps[0], tuning)}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-800/70 bg-slate-900/40 px-3 py-2 flex items-center text-xs text-slate-500">
                  Финальная нота урока!
                </div>
              )}

              {upcomingSteps[1] ? (
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 flex items-center gap-2.5 opacity-80">
                  <ArrowRight className="w-4 h-4 text-slate-500 shrink-0" />
                  <span
                    className="flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-black text-slate-950 shrink-0"
                    style={{ backgroundColor: FINGER_INFO[upcomingSteps[1].finger].color }}
                  >
                    {FINGER_INFO[upcomingSteps[1].finger].short}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Потом (+2)
                    </div>
                    <div className="text-xs text-slate-300 truncate">
                      {describeStepShort(upcomingSteps[1], tuning)}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-800/50 bg-slate-900/30 px-3 py-2 flex items-center text-xs text-slate-500">
                  —
                </div>
              )}
            </div>
          )}

          {/* Classical Treble-Clef Staff Notation (synchronized right above tablature!) */}
          {settings.showStaffNotation && !finishedSummary && (
            <StaffHighway
              steps={lesson.steps}
              stepIndex={stepIndex}
              active={active || isPreviewPlaying}
              isMatched={isTargetMatchedNow}
              semitoneOffset={tuning}
              hintOpacity={effectiveHintOpacity}
              hideHints={effectiveHideGuide}
              onSelectStep={handleSelectTabStep}
            />
          )}

          {/* Scrolling Tablature (Note Highway) */}
          {showTabHighway && !finishedSummary && (
            <TabHighway
              steps={lesson.steps}
              stepIndex={stepIndex}
              active={active || isPreviewPlaying}
              isMatched={isTargetMatchedNow}
              holdProgress={holdProgress}
              semitoneOffset={tuning}
              loopRange={loopEnabled ? [loopStart, loopEnd] : null}
              hintOpacity={effectiveHintOpacity}
              hideHints={effectiveHideGuide}
              onSelectStep={handleSelectTabStep}
              compact
            />
          )}

          {/* Animated Interactive Fretboard */}
          <Fretboard
            fretCount={visibleFretCount}
            targetStep={!finishedSummary ? currentStep : null}
            upcomingSteps={!finishedSummary ? upcomingSteps : []}
            detectedPosition={detectedPosition}
            detectedNoteName={frame.noteName}
            centsToTarget={centsToTarget}
            isMatched={isTargetMatchedNow}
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
            hintOpacity={effectiveHintOpacity}
            hideGuide={effectiveHideGuide}
          />

          {/* Note sequence timeline */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/65 p-3">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span>
                Ход упражнения:{' '}
                {Math.min(stepIndex + (finishedSummary ? 1 : 0), lesson.steps.length)} /{' '}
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
                const inLoop = loopEnabled && idx >= loopStart && idx <= loopEnd;
                return (
                  <button
                    key={idx}
                    onClick={() => {
                      playFretNote(
                        st.string,
                        st.fret,
                        settings.referenceVolume,
                        preset.synthTimbre,
                        tuning
                      );
                      if (!active) setStepIndex(idx);
                    }}
                    className={`shrink-0 rounded-xl border px-2.5 py-1.5 text-center transition cursor-pointer min-w-[54px] ${
                      isCurr
                        ? 'border-emerald-400 bg-emerald-500/20 text-white scale-105'
                        : inLoop
                          ? 'border-purple-400/50 bg-purple-500/15 text-purple-100'
                          : isPast
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-[11px] font-bold">
                      {fretToNoteName(st.string, st.fret, tuning)}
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
                  <div className="flex items-center gap-2 mb-1">
                    {[1, 2, 3].map((st) => {
                      const earned =
                        finishedSummary.accuracy >= 90
                          ? 3
                          : finishedSummary.accuracy >= 75
                            ? 2
                            : 1;
                      return (
                        <Star
                          key={st}
                          className={`w-6 h-6 ${
                            st <= earned
                              ? 'fill-amber-400 text-amber-400 drop-shadow'
                              : 'text-slate-700'
                          }`}
                        />
                      );
                    })}
                    {bestComboInTake >= 3 && (
                      <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-black text-amber-300">
                        <Flame className="w-3.5 h-3.5" />
                        Лучшее комбо: x{bestComboInTake}
                      </span>
                    )}
                  </div>
                  <h3 className="text-xl font-bold text-emerald-300">
                    🎉 Урок пройден! Результат сохранён
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Время: {finishedSummary.durationSec} сек
                    {finishedSummary.recordingSaved
                      ? ' • Аудиозапись дубля сохранена в «Прогресс»'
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
                      onClick={() => {
                        setSelectedLessonId(nextLessonInList.id);
                        revealOnSmallScreen(stageRef.current);
                      }}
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
                    Разбор наставника — над чем поработать:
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

              {/* Post-session LLM Mentor Review */}
              <div className="pt-2 border-t border-emerald-500/20 space-y-3">
                <button
                  onClick={async () => {
                    setSessionAiLoading(true);
                    setSessionAiError(null);
                    try {
                      const rep = await api.analyzeWithAi({
                        scope: 'session',
                        session: {
                          lessonTitle: lesson.title,
                          bpm: effectiveBpm,
                          accuracy: finishedSummary.accuracy,
                          avgClarity: finishedSummary.avgClarity,
                          avgCentsOff: finishedSummary.avgCentsOff,
                          durationSec: finishedSummary.durationSec,
                          problemNotes: finishedSummary.problemNotes,
                        },
                      });
                      setSessionAiReport(rep);
                    } catch (err) {
                      setSessionAiError(
                        err instanceof Error ? err.message : 'Ошибка запроса к ИИ'
                      );
                    } finally {
                      setSessionAiLoading(false);
                    }
                  }}
                  disabled={sessionAiLoading}
                  className="inline-flex items-center gap-2 rounded-xl border border-purple-400/40 bg-purple-500/20 px-4 py-2 text-xs font-bold text-purple-200 hover:bg-purple-500/30 cursor-pointer disabled:opacity-60"
                >
                  {sessionAiLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {sessionAiLoading
                    ? 'ИИ разбирает ваш подход...'
                    : 'Разобрать этот подход с ИИ-наставником'}
                </button>

                {sessionAiError && (
                  <p className="text-xs text-rose-300">{sessionAiError}</p>
                )}

                {sessionAiReport && (
                  <div className="rounded-2xl border border-purple-500/30 bg-slate-950/80 p-3.5 text-xs space-y-2">
                    <p className="text-slate-100 leading-relaxed">
                      {sessionAiReport.summary}
                    </p>
                    {sessionAiReport.focusAreas.length > 0 && (
                      <div className="text-amber-200">
                        <strong>На что обратить внимание:</strong>{' '}
                        {sessionAiReport.focusAreas.join(' • ')}
                      </div>
                    )}
                    {sessionAiReport.nextSteps.length > 0 && (
                      <div className="text-sky-200">
                        <strong>Следующий шаг:</strong>{' '}
                        {sessionAiReport.nextSteps.join(' • ')}
                      </div>
                    )}
                  </div>
                )}
              </div>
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
    </div>
  );
};
