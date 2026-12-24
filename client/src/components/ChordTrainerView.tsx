import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Volume2,
  Sparkles,
  CheckCircle2,
  Play,
  Square,
  Timer,
  Music2,
  Camera,
} from 'lucide-react';
import type { NoteStep, UserSettings } from '../../../shared/types';
import {
  CHORD_LIBRARY,
  CHORD_PROGRESSIONS,
  analyzeChroma,
  transposeChordDef,
  type GuitarChordDef,
} from '../audio/chordEngine';
import {
  FINGER_INFO,
  NOTE_NAMES,
  centsBetweenFrequencies,
  fretToMidi,
  midiToFrequency,
  pickBestPositionForMidi,
} from '../audio/musicTheory';
import type { PitchFrame } from '../audio/pitchEngine';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import { getEffectiveTuning } from '../audio/effectiveTuning';
import { playFretNote, playMetronomeClick, playSuccessPing } from '../audio/synth';
import { Fretboard } from './Fretboard';
import { ChordBox } from './ChordBox';
import { StrumTrainerPanel } from './StrumTrainerPanel';
import { HandMonitorPip } from './HandMonitorPip';
import { api } from '../api/client';

interface ChordTrainerViewProps {
  frame: PitchFrame;
  connected: boolean;
  settings: UserSettings;
  onConnect: () => void;
  onSessionSaved: () => void;
}

type ChordMode = 'strum' | 'arpeggio' | 'progression' | 'righthand';

export const ChordTrainerView: React.FC<ChordTrainerViewProps> = ({
  frame,
  connected,
  settings,
  onConnect,
  onSessionSaved,
}) => {
  const preset = INSTRUMENT_PRESETS[settings.guitarType];
  const tuning = getEffectiveTuning(settings);
  const [mode, setMode] = useState<ChordMode>('strum');
  const [chordFilter, setChordFilter] = useState<'all' | 'open' | 'power'>(
    settings.guitarType === 'electric' ? 'power' : 'open'
  );
  const [selectedChordId, setSelectedChordId] = useState(
    settings.guitarType === 'electric' ? 'E5' : 'Em'
  );
  const [progId, setProgId] = useState(
    settings.guitarType === 'electric' ? 'prog-rock-power' : CHORD_PROGRESSIONS[0].id
  );

  // Automatically switch chord bank & progression when user switches between classical/acoustic and electric
  useEffect(() => {
    if (settings.guitarType === 'electric') {
      setChordFilter('power');
      setSelectedChordId('E5');
      setProgId('prog-rock-power');
    } else {
      setChordFilter('open');
      setSelectedChordId('Em');
      setProgId('prog-em-am');
    }
  }, [settings.guitarType]);

  const visibleChords = useMemo(() => {
    const base =
      chordFilter === 'all'
        ? CHORD_LIBRARY
        : CHORD_LIBRARY.filter((c) => (c.chordType ?? 'open') === chordFilter);
    return base.map((c) => transposeChordDef(c, tuning));
  }, [chordFilter, tuning]);
  const [progIndex, setProgIndex] = useState(0);
  const [progRunning, setProgRunning] = useState(false);
  const [progBpm, setProgBpm] = useState(CHORD_PROGRESSIONS[0].bpm);
  const [changesDone, setChangesDone] = useState(0);
  const [arpeggioStepIdx, setArpeggioStepIdx] = useState(0);
  const [holdProgress, setHoldProgress] = useState(0);
  const [hitFlashKey, setHitFlashKey] = useState(0);
  const [strumSuccessToast, setStrumSuccessToast] = useState(false);
  const [handCameraEnabled, setHandCameraEnabled] = useState(false);

  const holdStartRef = useRef<number | null>(null);
  const cooldownUntilRef = useRef<number>(0);
  const progStartRef = useRef<number>(0);
  const lastStrumRef = useRef<{ chordId: string; onsetId: number } | null>(null);
  const scoreSumRef = useRef(0);

  const progression = useMemo(
    () => CHORD_PROGRESSIONS.find((p) => p.id === progId) ?? CHORD_PROGRESSIONS[0],
    [progId]
  );

  const activeChord: GuitarChordDef & { shapeName: string } = useMemo(() => {
    const id =
      mode === 'progression'
        ? progression.chords[progIndex % progression.chords.length]
        : selectedChordId;
    const raw = CHORD_LIBRARY.find((c) => c.id === id) ?? CHORD_LIBRARY[0];
    return transposeChordDef(raw, tuning);
  }, [mode, progression, progIndex, selectedChordId, tuning]);

  useEffect(() => {
    setProgBpm(progression.bpm);
    setProgIndex(0);
    setChangesDone(0);
    setProgRunning(false);
  }, [progression.id, progression.bpm]);

  useEffect(() => {
    setArpeggioStepIdx(0);
    setHoldProgress(0);
    holdStartRef.current = null;
  }, [selectedChordId, mode]);

  // Metronome in progression mode
  useEffect(() => {
    if (mode !== 'progression' || !progRunning) return;
    const intervalMs = Math.round((60 / Math.max(35, progBpm)) * 1000);
    let beat = 0;
    playMetronomeClick(true, settings.metronomeVolume);
    const id = window.setInterval(() => {
      beat = (beat + 1) % 4;
      playMetronomeClick(beat === 0, settings.metronomeVolume);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [mode, progRunning, progBpm, settings.metronomeVolume]);

  // Chromagram evaluation for active chord (transposed for Guitalele +5 when selected!)
  const chromaEval = useMemo(
    () => analyzeChroma(frame.chroma, tuning),
    [frame.chroma, tuning]
  );
  const targetChordScore = useMemo(
    () => chromaEval.scoreForChord(activeChord),
    [chromaEval, activeChord]
  );

  const isStrumMatched =
    frame.active &&
    targetChordScore.score >= 0.64 &&
    targetChordScore.missingNotes.length === 0;

  // Playable strings of current chord (for arpeggio check & fretboard overlay)
  const playableSteps: NoteStep[] = useMemo(
    () =>
      activeChord.fingering
        .filter((f) => f.fret >= 0)
        .map((f) => ({
          string: f.string,
          fret: f.fret,
          finger: f.finger,
        })),
    [activeChord]
  );

  const activeArpeggioStep =
    mode === 'arpeggio' ? playableSteps[arpeggioStepIdx] ?? null : null;

  const detectedPos = useMemo(() => {
    if (frame.midi === null) return null;
    return pickBestPositionForMidi(
      frame.midi,
      activeArpeggioStep,
      12,
      tuning
    );
  }, [frame.midi, activeArpeggioStep, tuning]);

  // Real-time detection loop for Strum, Progression, and Arpeggio modes
  useEffect(() => {
    const now = frame.timestamp || performance.now();
    if (now < cooldownUntilRef.current) return;

    if (mode === 'strum' || (mode === 'progression' && progRunning)) {
      // Один удар засчитывается один раз, даже если аккорд ещё звенит
      const stillRinging =
        lastStrumRef.current?.chordId === activeChord.id &&
        lastStrumRef.current.onsetId === frame.onsetId;
      if (isStrumMatched && !stillRinging) {
        if (holdStartRef.current === null) holdStartRef.current = now;
        const held = now - holdStartRef.current;
        const needed = mode === 'progression' ? 160 : 220;
        setHoldProgress(Math.min(1, held / needed));
        if (held >= needed) {
          holdStartRef.current = null;
          setHoldProgress(0);
          setHitFlashKey((k) => k + 1);
          playSuccessPing(settings.referenceVolume * 0.5);
          cooldownUntilRef.current = now + 450;
          lastStrumRef.current = { chordId: activeChord.id, onsetId: frame.onsetId };

          if (mode === 'progression') {
            scoreSumRef.current += Math.min(1, targetChordScore.score);
            setChangesDone((c) => c + 1);
            setProgIndex((idx) => (idx + 1) % progression.chords.length);
          } else {
            setStrumSuccessToast(true);
            window.setTimeout(() => setStrumSuccessToast(false), 1200);
          }
        }
      } else {
        holdStartRef.current = null;
        setHoldProgress(0);
      }
      return;
    }

    // Arpeggio string-by-string mode
    if (mode === 'arpeggio' && activeArpeggioStep && frame.frequency) {
      const targetFreq = midiToFrequency(
        fretToMidi(
          activeArpeggioStep.string,
          activeArpeggioStep.fret,
          tuning
        )
      );
      const cents = Math.abs(centsBetweenFrequencies(frame.frequency, targetFreq));
      if (cents <= settings.toleranceCents && frame.clarity >= settings.minClarity) {
        if (holdStartRef.current === null) holdStartRef.current = now;
        const held = now - holdStartRef.current;
        setHoldProgress(Math.min(1, held / settings.holdDurationMs));
        if (held >= settings.holdDurationMs) {
          holdStartRef.current = null;
          setHoldProgress(0);
          setHitFlashKey((k) => k + 1);
          playSuccessPing(settings.referenceVolume * 0.5);
          cooldownUntilRef.current = now + 180;
          setArpeggioStepIdx((i) => (i + 1) % playableSteps.length);
        }
      } else {
        holdStartRef.current = null;
        setHoldProgress(0);
      }
    }
  }, [
    mode,
    progRunning,
    isStrumMatched,
    activeChord.id,
    targetChordScore.score,
    activeArpeggioStep,
    frame,
    playableSteps.length,
    progression.chords.length,
    settings.toleranceCents,
    settings.minClarity,
    settings.holdDurationMs,
    settings.referenceVolume,
  ]);

  const chordLabel = (id: string) => {
    const raw = CHORD_LIBRARY.find((c) => c.id === id);
    return raw ? transposeChordDef(raw, tuning).name : id;
  };

  const strumReferenceChord = () => {
    playableSteps.forEach((st, idx) => {
      window.setTimeout(() => {
        playFretNote(
          st.string,
          st.fret,
          settings.referenceVolume * 0.75,
          preset.synthTimbre,
          tuning
        );
      }, idx * 35);
    });
  };

  const stopProgressionAndSave = async () => {
    setProgRunning(false);
    const durationSec = Math.max(1, Math.round((performance.now() - progStartRef.current) / 1000));
    if (changesDone > 0) {
      try {
        await api.createSession({
          lessonId: progression.id,
          lessonTitle: `${progression.name} (${changesDone} смен)`,
          category: 'chords',
          mode: 'chords',
          bpm: progBpm,
          durationSec,
          totalNotes: changesDone,
          cleanHits: changesDone,
          accuracy: Math.round((scoreSumRef.current / changesDone) * 100),
          avgClarity: Number((scoreSumRef.current / changesDone).toFixed(2)),
          avgCentsOff: 0,
          problemNotes: [],
        });
        onSessionSaved();
      } catch (err) {
        console.error('Failed to save chord session:', err);
      }
    }
  };

  const chordPcSet = useMemo(
    () => new Set(activeChord.pitchClasses),
    [activeChord]
  );

  const changesPerMinute =
    progRunning && progStartRef.current > 0 && changesDone > 0
      ? Math.round((changesDone / Math.max(1, (performance.now() - progStartRef.current) / 1000)) * 60)
      : 0;

  return (
    <div className="space-y-5">
      {/* Mode Switcher */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Тренажёр аккордов (бой и перебор)</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Распознавание аккордов боем в реальном времени по 12-тональной хромаграмме + проверка чистоты каждой струны.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setHandCameraEnabled((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              handCameraEnabled
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
            }`}
            title="Включить автоматическую проверку пальцев и запястья через камеру"
          >
            <Camera className="w-3.5 h-3.5 text-emerald-400" />
            Контроль рук
          </button>

          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs">
            {(
              [
                ['strum', 'Бой (Хромаграмма)'],
                ['righthand', 'Ритм боя (↓ ↑)'],
                ['arpeggio', 'Проверка перебором'],
                ['progression', 'Смена аккордов'],
              ] as [ChordMode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`rounded-lg px-3 py-1.5 font-semibold transition cursor-pointer ${
                  mode === m
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Automatic Hand & Finger Camera Monitor inside Chord Trainer */}
      <HandMonitorPip
        enabled={handCameraEnabled}
        frame={frame}
        micConnected={connected}
        settings={settings}
        onClose={() => setHandCameraEnabled(false)}
      />

      {/* Chord Picker OR Progression Picker */}
      {mode !== 'progression' ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                ['open', 'Открытые (Классика / Акустика)'],
                ['power', 'Пауэр-аккорды (Электро / Рок)'],
                ['all', 'Все аккорды'],
              ] as ['open' | 'power' | 'all', string][]
            ).map(([f, label]) => (
              <button
                key={f}
                onClick={() => setChordFilter(f)}
                className={`rounded-lg px-2.5 py-1 font-semibold transition cursor-pointer ${
                  chordFilter === f
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                    : 'bg-slate-900/70 text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {visibleChords.map((ch) => (
              <button
                key={ch.id}
                onClick={() => setSelectedChordId(ch.id)}
                className={`rounded-xl border px-3.5 py-2 text-sm font-bold transition cursor-pointer ${
                  selectedChordId === ch.id
                    ? 'border-emerald-400 bg-emerald-500/20 text-white shadow-md shadow-emerald-500/15'
                    : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
                }`}
              >
                {ch.name}
                <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                  {ch.ruName}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            {CHORD_PROGRESSIONS.map((p) => (
              <button
                key={p.id}
                onClick={() => setProgId(p.id)}
                className={`rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                  progId === p.id
                    ? 'border-emerald-400 bg-emerald-500/15 text-white'
                    : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-bold">{p.name}</div>
                <div className="text-[11px] text-slate-400">{p.subtitle}</div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <div className="flex items-center gap-2">
              {progression.chords.map((cName, idx) => (
                <div
                  key={idx}
                  className={`rounded-xl px-4 py-2 text-base font-black border transition ${
                    idx === progIndex
                      ? 'border-emerald-400 bg-emerald-500/25 text-white scale-105'
                      : 'border-slate-800 bg-slate-950 text-slate-400'
                  }`}
                >
                  {chordLabel(cName)}
                </div>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <Timer className="w-3.5 h-3.5 text-sky-400" />
                <input
                  type="range"
                  min={40}
                  max={110}
                  value={progBpm}
                  onChange={(e) => setProgBpm(Number(e.target.value))}
                  className="w-20 accent-emerald-400"
                />
                <span className="font-mono font-bold">{progBpm} BPM</span>
              </div>

              {progRunning && (
                <span className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1 text-xs font-bold text-emerald-300">
                  Смен: {changesDone} ({changesPerMinute}/мин)
                </span>
              )}

              {!progRunning ? (
                <button
                  onClick={() => {
                    if (!connected) onConnect();
                    progStartRef.current = performance.now();
                    scoreSumRef.current = 0;
                    lastStrumRef.current = null;
                    setChangesDone(0);
                    setProgIndex(0);
                    setProgRunning(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Старт смены
                </button>
              ) : (
                <button
                  onClick={stopProgressionAndSave}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 border border-rose-500/40 px-4 py-2 text-xs font-semibold text-rose-200 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Завершить и сохранить
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Right-Hand Strumming Rhythm Trainer (4th tab inside Chord Trainer!) */}
      {mode === 'righthand' && (
        <StrumTrainerPanel
          chord={activeChord}
          frame={frame}
          connected={connected}
          settings={settings}
          effectiveOffset={tuning}
          onConnect={onConnect}
        />
      )}

      {/* Active Chord Info + Real-Time Chromagram */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Chord fingering summary card + Classic Vertical Chord Box */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
            <ChordBox
              chord={activeChord}
              leftHanded={settings.leftHanded}
              highlightString={activeArpeggioStep?.string ?? null}
            />

            <div className="flex-1 w-full flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-3xl font-black text-white">{activeChord.name}</div>
                  <div className="text-xs text-sky-300">{activeChord.ruName}</div>
                </div>
                <button
                  onClick={strumReferenceChord}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer shrink-0"
                >
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                  Звук
                </button>
              </div>

              {/* String-by-string fingering grid */}
              <div className="grid grid-cols-6 gap-1 text-center">
                {activeChord.fingering.map((f) => (
                  <div
                    key={f.string}
                    className={`rounded-lg border py-1.5 px-0.5 ${
                      f.fret === -1
                        ? 'border-rose-500/30 bg-rose-500/10'
                        : f.fret === 0
                          ? 'border-sky-500/30 bg-sky-500/10'
                          : 'border-emerald-500/30 bg-emerald-500/10'
                    }`}
                  >
                    <div className="text-[9px] text-slate-400">{f.string}-я</div>
                    <div className="text-xs font-black text-white mt-0.5">
                      {f.fret === -1 ? '✕' : f.fret === 0 ? '0' : `${f.fret}л`}
                    </div>
                    <div className="text-[9px] text-slate-300">
                      {f.fret === -1 ? '—' : f.fret === 0 ? 'отк' : `${f.finger}п`}
                    </div>
                  </div>
                ))}
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">{activeChord.tip}</p>
            </div>
          </div>
        </div>

        {/* Live 12-Bin Chromagram & Match Meter */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Music2 className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-white">
                Живая хромаграмма (распознавание боя)
              </h3>
            </div>
            <div className="text-xs">
              {!connected ? (
                <button
                  onClick={onConnect}
                  className="text-emerald-400 underline font-semibold cursor-pointer"
                >
                  Включить микрофон →
                </button>
              ) : strumSuccessToast || isStrumMatched ? (
                <span className="inline-flex items-center gap-1 text-emerald-300 font-bold">
                  <CheckCircle2 className="w-4 h-4" />
                  Аккорд {activeChord.name} распознан чисто!
                </span>
              ) : chromaEval.detectedChord ? (
                <span className="text-sky-300">
                  Сейчас слышно: <strong>{chromaEval.detectedChord}</strong> (
                  {Math.round(chromaEval.confidence * 100)}%)
                </span>
              ) : (
                <span className="text-slate-400">Ударьте по струнам (бой вниз)...</span>
              )}
            </div>
          </div>

          {/* 12 Chroma Bars */}
          <div className="grid grid-cols-12 gap-1.5 items-end h-28 pt-2">
            {NOTE_NAMES.map((note, pc) => {
              const val = frame.chroma[pc] ?? 0;
              const isInTarget = chordPcSet.has(pc);
              return (
                <div
                  key={note}
                  className="flex flex-col items-center justify-end h-full"
                >
                  <div
                    className={`w-full rounded-t-md transition-all duration-75 ${
                      isInTarget
                        ? val >= 0.24
                          ? 'bg-emerald-400 shadow-sm shadow-emerald-400/50'
                          : 'bg-emerald-900/60 border border-emerald-500/40'
                        : val >= 0.35
                          ? 'bg-rose-400/80'
                          : 'bg-slate-800'
                    }`}
                    style={{ height: `${Math.max(8, Math.round(val * 100))}%` }}
                  />
                  <span
                    className={`mt-1 text-[10px] font-bold ${
                      isInTarget ? 'text-emerald-300' : 'text-slate-500'
                    }`}
                  >
                    {note}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Match score + missing notes mentor feedback */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">
                Совпадение с {activeChord.name}:{' '}
                <strong className="text-white">
                  {Math.round(targetChordScore.score * 100)}%
                </strong>
              </span>
              <span className="text-slate-300">
                {targetChordScore.presentNotes.length > 0 && (
                  <span className="text-emerald-400 mr-2">
                    Слышно: {targetChordScore.presentNotes.join(', ')}
                  </span>
                )}
                {frame.active && targetChordScore.missingNotes.length > 0 && (
                  <span className="text-amber-300">
                    Не хватает: {targetChordScore.missingNotes.join(', ')}
                  </span>
                )}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-100 ${
                  isStrumMatched ? 'bg-emerald-400' : 'bg-sky-400'
                }`}
                style={{ width: `${Math.round(targetChordScore.score * 100)}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Animated Fretboard showing chord fingering */}
      <Fretboard
        fretCount={Math.max(8, ...playableSteps.map((s) => s.fret + 2))}
        targetStep={activeArpeggioStep}
        extraMarkers={mode !== 'arpeggio' ? playableSteps : playableSteps.filter((_, i) => i !== arpeggioStepIdx)}
        detectedPosition={detectedPos}
        isMatched={mode === 'arpeggio' ? holdProgress > 0 : isStrumMatched}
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

      {mode === 'arpeggio' && activeArpeggioStep && (
        <div className="rounded-2xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-xs text-sky-100 flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-sky-300 shrink-0" />
          <span>
            Зажмите весь аккорд <strong>{activeChord.name}</strong> и дёрните{' '}
            <strong>{activeArpeggioStep.string}-ю струну</strong> (
            {activeArpeggioStep.fret === 0
              ? 'открытая'
              : `${activeArpeggioStep.fret}-й лад, палец ${FINGER_INFO[activeArpeggioStep.finger].short}`}
            ). Проверка по струнам: шаг {arpeggioStepIdx + 1} / {playableSteps.length}.
          </span>
        </div>
      )}
    </div>
  );
};
