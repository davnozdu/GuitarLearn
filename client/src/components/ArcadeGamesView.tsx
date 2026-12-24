import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Gamepad2,
  Play,
  Square,
  Flame,
  Trophy,
  Timer,
  Layers,
  Music2,
  RotateCcw,
} from 'lucide-react';
import type { UserSettings } from '../../../shared/types';
import {
  CHORD_LIBRARY,
  analyzeChroma,
  transposeChordDef,
} from '../audio/chordEngine';
import {
  centsBetweenFrequencies,
  fretToMidi,
  midiToFrequency,
  midiToNoteInfo,
  pickBestPositionForMidi,
} from '../audio/musicTheory';
import type { PitchFrame } from '../audio/pitchEngine';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import { getEffectiveTuning } from '../audio/effectiveTuning';
import { playFretNote, playSuccessPing } from '../audio/synth';
import { ChordBox } from './ChordBox';
import { Fretboard } from './Fretboard';
import { SingleNoteStaff } from './StaffNotation';
import { api } from '../api/client';

interface ArcadeGamesViewProps {
  frame: PitchFrame;
  connected: boolean;
  settings: UserSettings;
  onConnect: () => void;
  onSessionSaved: () => void;
}

type ArcadeGameId = 'chord_battle' | 'note_sprint';

const CHORD_DUELS: { id: string; pair: [string, string]; label: string }[] = [
  { id: 'em-am', pair: ['Em', 'Am'], label: 'Em ↔ Am (Старт)' },
  { id: 'am-c', pair: ['Am', 'C'], label: 'Am ↔ C (1 палец!)' },
  { id: 'g-d', pair: ['G', 'D'], label: 'G ↔ D (Хит)' },
  { id: 'am-dm', pair: ['Am', 'Dm'], label: 'Am ↔ Dm' },
  { id: 'e5-a5', pair: ['E5', 'A5'], label: 'E5 ↔ A5 (Рок)' },
];

const SPRINT_DURATION = 60;

export const ArcadeGamesView: React.FC<ArcadeGamesViewProps> = ({
  frame,
  connected,
  settings,
  onConnect,
  onSessionSaved,
}) => {
  const preset = INSTRUMENT_PRESETS[settings.guitarType];
  const tuning = getEffectiveTuning(settings);
  const [game, setGame] = useState<ArcadeGameId>('chord_battle');
  const [duelId, setDuelId] = useState(
    settings.guitarType === 'electric' ? 'e5-a5' : 'em-am'
  );
  const [sprintMaxFret, setSprintMaxFret] = useState<3 | 5>(3);

  const [running, setRunning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(SPRINT_DURATION);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [finished, setFinished] = useState(false);

  // Chord battle state
  const [duelSide, setDuelSide] = useState<0 | 1>(0);
  // Note sprint state
  const [sprintTarget, setSprintTarget] = useState<{
    string: 1 | 2 | 3 | 4 | 5 | 6;
    fret: number;
    midi: number;
  }>({ string: 1, fret: 0, midi: fretToMidi(1, 0, tuning) });
  const [hitFlashKey, setHitFlashKey] = useState(0);

  const holdStartRef = useRef<number | null>(null);
  const cooldownUntilRef = useRef<number>(0);
  const scoreRef = useRef<number>(0);
  const comboRef = useRef(0);
  /** Сумма качества засчитанных попаданий, 0..1 каждое */
  const qualityRef = useRef(0);
  const deadlineRef = useRef(0);

  const duel = useMemo(
    () => CHORD_DUELS.find((d) => d.id === duelId) ?? CHORD_DUELS[0],
    [duelId]
  );

  const chordPair = useMemo(() => {
    return duel.pair.map((id) => {
      const raw = CHORD_LIBRARY.find((c) => c.id === id) ?? CHORD_LIBRARY[0];
      return transposeChordDef(raw, tuning);
    });
  }, [duel, tuning]);

  const activeChord = chordPair[duelSide];

  const pickNextSprintNote = useCallback(
    (avoidMidi?: number) => {
      const pool: { string: 1 | 2 | 3 | 4 | 5 | 6; fret: number; midi: number }[] = [];
      for (const s of [1, 2, 3, 4, 5, 6] as const) {
        for (let f = 0; f <= sprintMaxFret; f++) {
          const midi = fretToMidi(s, f, tuning);
          const info = midiToNoteInfo(midi);
          if (!info.note.includes('#')) {
            pool.push({ string: s, fret: f, midi });
          }
        }
      }
      const filtered =
        avoidMidi !== undefined ? pool.filter((p) => p.midi !== avoidMidi) : pool;
      return filtered[Math.floor(Math.random() * filtered.length)] ?? pool[0];
    },
    [sprintMaxFret, tuning]
  );

  const saveArcadeResult = useCallback(
    async (finalScore: number) => {
      if (finalScore <= 0) return;
      try {
        await api.createSession({
          lessonId:
            game === 'chord_battle'
              ? `arcade-chords-${duel.id}`
              : `arcade-notes-${sprintMaxFret}`,
          lessonTitle:
            game === 'chord_battle'
              ? `Битва аккордов 60с: ${duel.label} (${finalScore} смен)`
              : `Спринт нот 60с (${finalScore} нот)`,
          category: game === 'chord_battle' ? 'chords' : 'basics',
          mode: game === 'chord_battle' ? 'chords' : 'speed',
          bpm: finalScore,
          durationSec: SPRINT_DURATION,
          totalNotes: finalScore,
          cleanHits: finalScore,
          accuracy: Math.round((qualityRef.current / finalScore) * 100),
          avgClarity: Number((qualityRef.current / finalScore).toFixed(2)),
          avgCentsOff: 0,
          problemNotes: [],
        });
        onSessionSaved();
      } catch (err) {
        console.error('Failed to save arcade score:', err);
      }
    },
    [game, duel, sprintMaxFret, onSessionSaved]
  );

  const saveResultRef = useRef(saveArcadeResult);
  saveResultRef.current = saveArcadeResult;

  // 60-second countdown timer
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadlineRef.current - performance.now()) / 1000));
      setTimeLeft(left);
      if (left > 0) return;
      window.clearInterval(id);
      setRunning(false);
      setFinished(true);
      void saveResultRef.current(scoreRef.current);
    }, 200);
    return () => window.clearInterval(id);
  }, [running]);

  const bumpCombo = () => {
    const next = (comboRef.current += 1);
    setCombo(next);
    setBestCombo((b) => Math.max(b, next));
  };

  const startGame = () => {
    if (!connected) onConnect();
    scoreRef.current = 0;
    comboRef.current = 0;
    qualityRef.current = 0;
    deadlineRef.current = performance.now() + SPRINT_DURATION * 1000;
    holdStartRef.current = null;
    cooldownUntilRef.current = performance.now() + 250;
    setScore(0);
    setCombo(0);
    setBestCombo(0);
    setTimeLeft(SPRINT_DURATION);
    setFinished(false);
    setDuelSide(0);
    if (game === 'note_sprint') {
      const first = pickNextSprintNote();
      setSprintTarget(first);
      playFretNote(
        first.string,
        first.fret,
        settings.referenceVolume * 0.55,
        preset.synthTimbre,
        tuning
      );
    }
    setRunning(true);
  };

  // Live chromagram for Chord Battle
  const chromaEval = useMemo(
    () => analyzeChroma(frame.chroma, tuning),
    [frame.chroma, tuning]
  );
  const chordScore = useMemo(
    () => chromaEval.scoreForChord(activeChord),
    [chromaEval, activeChord]
  );
  const chordMatched =
    running &&
    game === 'chord_battle' &&
    frame.active &&
    chordScore.score >= 0.62 &&
    chordScore.missingNotes.length === 0;

  // Live pitch for Note Sprint
  const sprintFreq = midiToFrequency(sprintTarget.midi);
  const sprintCents = frame.frequency
    ? Math.round(centsBetweenFrequencies(frame.frequency, sprintFreq))
    : null;
  const noteMatched =
    running &&
    game === 'note_sprint' &&
    sprintCents !== null &&
    Math.abs(sprintCents) <= Math.max(30, settings.toleranceCents) &&
    frame.clarity >= settings.minClarity;

  useEffect(() => {
    if (!running) return;
    const now = frame.timestamp || performance.now();
    if (now < cooldownUntilRef.current) return;

    if (game === 'chord_battle') {
      if (chordMatched) {
        if (holdStartRef.current === null) holdStartRef.current = now;
        if (now - holdStartRef.current >= 120) {
          holdStartRef.current = null;
          cooldownUntilRef.current = now + 340;
          scoreRef.current += 1;
          setScore(scoreRef.current);
          qualityRef.current += Math.min(1, chordScore.score);
          bumpCombo();
          playSuccessPing(settings.referenceVolume * 0.5);
          setDuelSide((s) => (s === 0 ? 1 : 0));
        }
      } else {
        holdStartRef.current = null;
      }
      return;
    }

    if (game === 'note_sprint') {
      if (noteMatched) {
        if (holdStartRef.current === null) holdStartRef.current = now;
        if (now - holdStartRef.current >= 95) {
          holdStartRef.current = null;
          cooldownUntilRef.current = now + 220;
          scoreRef.current += 1;
          setScore(scoreRef.current);
          qualityRef.current += Math.min(1, frame.clarity);
          setHitFlashKey((k) => k + 1);
          bumpCombo();
          playSuccessPing(settings.referenceVolume * 0.5);
          const next = pickNextSprintNote(sprintTarget.midi);
          setSprintTarget(next);
        }
      } else {
        holdStartRef.current = null;
      }
    }
  }, [
    running,
    game,
    frame,
    chordMatched,
    chordScore.score,
    noteMatched,
    settings.referenceVolume,
    sprintTarget.midi,
    pickNextSprintNote,
  ]);

  const detectedPos = useMemo(() => {
    if (frame.midi === null) return null;
    return pickBestPositionForMidi(
      frame.midi,
      game === 'note_sprint' ? sprintTarget : null,
      preset.fretCount,
      tuning
    );
  }, [frame.midi, game, sprintTarget, preset.fretCount, tuning]);

  const sprintTargetInfo = midiToNoteInfo(sprintTarget.midi);

  return (
    <div className="space-y-5">
      {/* Header & Game Picker */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-300 mb-1">
              <Gamepad2 className="w-3.5 h-3.5" />
              Мини-игры на 60 секунд • Бей свой рекорд!
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-white">
              Гитарная аркада (60 секунд)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Превращаем отработку аккордов и нот в весёлый 1-минутный спринт с комбо и рекордами.
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs">
            <button
              onClick={() => {
                setRunning(false);
                setFinished(false);
                setGame('chord_battle');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold cursor-pointer transition ${
                game === 'chord_battle'
                  ? 'bg-amber-400/20 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Битва аккордов (60с)
            </button>
            <button
              onClick={() => {
                setRunning(false);
                setFinished(false);
                setGame('note_sprint');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold cursor-pointer transition ${
                game === 'note_sprint'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Music2 className="w-3.5 h-3.5" />
              Спринт нот (60с)
            </button>
          </div>
        </div>

        {/* Game Controls & Live Scoreboard */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800">
          {game === 'chord_battle' ? (
            <div className="flex flex-wrap gap-1.5 text-xs">
              {CHORD_DUELS.map((d) => (
                <button
                  key={d.id}
                  onClick={() => setDuelId(d.id)}
                  disabled={running}
                  className={`rounded-xl border px-3 py-1.5 font-semibold cursor-pointer ${
                    duelId === d.id
                      ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-400">Область грифа:</span>
              {([3, 5] as const).map((mf) => (
                <button
                  key={mf}
                  onClick={() => setSprintMaxFret(mf)}
                  disabled={running}
                  className={`rounded-xl border px-3 py-1.5 font-semibold cursor-pointer ${
                    sprintMaxFret === mf
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400'
                  }`}
                >
                  Лады 0–{mf}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-1.5 text-xs">
              <span
                className={`inline-flex items-center gap-1 font-mono font-black text-base ${
                  timeLeft <= 10 && running ? 'text-rose-400 animate-pulse' : 'text-white'
                }`}
              >
                <Timer className="w-4 h-4 text-sky-400" />
                {timeLeft}с
              </span>
              <span className="text-slate-600">|</span>
              <span className="font-black text-emerald-400 text-base">
                Счёт: {score}
              </span>
              {combo >= 3 && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/20 px-2 py-0.5 font-black text-amber-300">
                  <Flame className="w-3.5 h-3.5" /> x{combo}
                </span>
              )}
            </div>

            {!running ? (
              <button
                onClick={startGame}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-xs font-black text-slate-950 hover:bg-amber-300 shadow-lg shadow-amber-500/25 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                Старт 60с!
              </button>
            ) : (
              <button
                onClick={() => setRunning(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 border border-rose-500/40 px-4 py-2 text-xs font-bold text-rose-200 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Стоп
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Finished Banner */}
      {finished && (
        <div className="rounded-3xl border border-amber-400/50 bg-gradient-to-r from-amber-950/50 via-slate-900 to-emerald-950/40 p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-2xl font-black text-amber-300">
              <Trophy className="w-7 h-7" />
              Время вышло! Результат: {score}{' '}
              {game === 'chord_battle' ? 'смен/мин' : 'нот/мин'}
            </div>
            <p className="text-sm text-slate-300">
              Лучшее комбо: <strong>x{bestCombo}</strong> •{' '}
              {score >= 30
                ? 'Потрясающий уровень! 🏆'
                : score >= 15
                  ? 'Отличный темп, пальцы уже уверенные! 🔥'
                  : 'Классный старт — попробуй побить этот результат завтра!'}
            </p>
          </div>
          <button
            onClick={startGame}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-emerald-400 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Ещё 60 секунд!
          </button>
        </div>
      )}

      {/* GAME 1: 60-Second Chord Battle Arena */}
      {game === 'chord_battle' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {chordPair.map((ch, idx) => {
            const isTarget = duelSide === idx;
            return (
              <div
                key={ch.id}
                className={`rounded-3xl border p-5 flex flex-col sm:flex-row items-center gap-5 transition-all duration-150 ${
                  isTarget && running
                    ? 'border-emerald-400 bg-emerald-500/15 scale-[1.01] shadow-xl shadow-emerald-950/50'
                    : 'border-slate-800 bg-slate-900/60 opacity-60'
                }`}
              >
                <ChordBox chord={ch} leftHanded={settings.leftHanded} />
                <div className="text-center sm:text-left space-y-2">
                  <span
                    className={`inline-block rounded-full px-3 py-0.5 text-xs font-black ${
                      isTarget
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {isTarget ? 'ИГРАЙ СЕЙЧАС!' : 'СЛЕДУЮЩИЙ'}
                  </span>
                  <div className="text-4xl font-black text-white">{ch.name}</div>
                  <div className="text-xs text-slate-300">{ch.ruName}</div>
                  {isTarget && running && (
                    <div className="h-2.5 w-44 rounded-full bg-slate-800 overflow-hidden mx-auto sm:mx-0">
                      <div
                        className="h-full bg-emerald-400 transition-all duration-75"
                        style={{ width: `${Math.round(chordScore.score * 100)}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* GAME 2: 60-Second Note Sprint Arena */}
      {game === 'note_sprint' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            <div className="md:col-span-5">
              <SingleNoteStaff
                midi={sprintTarget.midi}
                playedMidi={frame.midi}
                showLabel
                matched={noteMatched}
              />
            </div>
            <div className="md:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                Поймай ноту как можно быстрее!
              </div>
              <div className="text-4xl font-black text-white">
                {sprintTargetInfo.ruNote}{' '}
                <span className="text-sky-400 font-mono">({sprintTargetInfo.fullName})</span>
              </div>
              <p className="text-xs text-slate-300">
                Сыграйте на реальной гитаре или кликните нужный лад на грифе ниже (подсказка: струна{' '}
                <strong>{sprintTarget.string}</strong>).
              </p>
            </div>
          </div>

          <Fretboard
            fretCount={preset.fretCount}
            detectedPosition={detectedPos}
            detectedNoteName={frame.noteName}
            isMatched={noteMatched}
            isBuzzing={frame.buzzing}
            signalRms={frame.rms}
            hitFlashKey={hitFlashKey}
            leftHanded={settings.leftHanded}
            showNoteNames={settings.showNoteNames}
            showAllNotes={settings.showFretboardNotes}
            onFretClick={(s, f) => {
              if (!running) return;
              if (fretToMidi(s, f, tuning) === sprintTarget.midi) {
                scoreRef.current += 1;
                setScore(scoreRef.current);
                setHitFlashKey((k) => k + 1);
                qualityRef.current += 1;
                bumpCombo();
                playSuccessPing(settings.referenceVolume * 0.5);
                setSprintTarget(pickNextSprintNote(sprintTarget.midi));
              }
            }}
            previewVolume={settings.referenceVolume}
            synthTimbre={preset.synthTimbre}
            semitoneOffset={tuning}
          />
        </div>
      )}
    </div>
  );
};
