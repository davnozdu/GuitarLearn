import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Square,
  Volume2,
  Drum,
  Activity,
  Mic,
  CheckCircle2,
} from 'lucide-react';
import type { UserSettings } from '../../../shared/types';
import type { GuitarChordDef } from '../audio/chordEngine';
import type { TuningOffset } from '../audio/musicTheory';
import type { PitchFrame } from '../audio/pitchEngine';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import { playFretNote } from '../audio/synth';
import {
  DRUM_PATTERNS,
  getPatternHitsForStep,
  triggerDrumVoice,
  type DrumPatternId,
} from '../audio/drumGrooves';

export type StrumAction = 'D' | 'U' | 'X' | '-';

export interface StrumPatternDef {
  id: string;
  name: string;
  badge: string;
  description: string;
  defaultBpm: number;
  counts: string[];
  steps: StrumAction[];
}

export const STRUM_PATTERNS: StrumPatternDef[] = [
  {
    id: 'six',
    name: 'Бой «Шестёрка» (хит №1)',
    badge: '80% песен',
    description:
      'Самый популярный гитарный бой в мире! Счёт «1 и 2 и 3 и 4 и»: Вниз — (пауза) — Вниз — Вверх — (пауза) — Вверх — Вниз — Вверх.',
    defaultBpm: 76,
    counts: ['1', 'и', '2', 'и', '3', 'и', '4', 'и'],
    steps: ['D', '-', 'D', 'U', '-', 'U', 'D', 'U'],
  },
  {
    id: 'four',
    name: 'Бой «Четвёрка» с глушением',
    badge: 'Дворовый / поп',
    description:
      'Чёткий, качающий бой на 4 шага: Вниз — Вверх — Приглушка ладонью (✕) — Вверх.',
    defaultBpm: 82,
    counts: ['1', 'и', '2', 'и', '3', 'и', '4', 'и'],
    steps: ['D', 'U', 'X', 'U', 'D', 'U', 'X', 'U'],
  },
  {
    id: 'basic',
    name: 'Простой старт (ровные четверти)',
    badge: 'День 1',
    description:
      'Ровные уверенные удары вниз на каждую сильную долю — идеально для самого начала.',
    defaultBpm: 72,
    counts: ['1', 'и', '2', 'и', '3', 'и', '4', 'и'],
    steps: ['D', '-', 'D', '-', 'D', '-', 'D', '-'],
  },
  {
    id: 'rock8',
    name: 'Рок-восьмёрки (драйв)',
    badge: 'Рок / Электро',
    description:
      'Энергичные ровные восьмые с акцентом на 2 и 4 долю — звучит мощно на акустике и электрогитаре.',
    defaultBpm: 92,
    counts: ['1', 'и', '2', 'и', '3', 'и', '4', 'и'],
    steps: ['D', 'U', 'D', 'U', 'D', 'U', 'D', 'U'],
  },
  {
    id: 'waltz',
    name: 'Вальс (3/4)',
    badge: '3 доли',
    description: 'Лёгкий вальсовый ритм «Раз — два — три» (Вниз — пауза — Вниз — Вверх — Вниз — Вверх).',
    defaultBpm: 80,
    counts: ['1', 'и', '2', 'и', '3', 'и'],
    steps: ['D', '-', 'D', 'U', 'D', 'U'],
  },
];

interface StrumTrainerPanelProps {
  chord: GuitarChordDef;
  frame: PitchFrame;
  connected: boolean;
  settings: UserSettings;
  effectiveOffset: TuningOffset;
  onConnect: () => void;
}

export const StrumTrainerPanel: React.FC<StrumTrainerPanelProps> = ({
  chord,
  frame,
  connected,
  settings,
  effectiveOffset,
  onConnect,
}) => {
  const preset = INSTRUMENT_PRESETS[settings.guitarType];
  const [patternId, setPatternId] = useState(STRUM_PATTERNS[0].id);
  const [bpm, setBpm] = useState(STRUM_PATTERNS[0].defaultBpm);
  const [groove, setGroove] = useState<DrumPatternId>('shaker');
  const [demoSound, setDemoSound] = useState(true);
  const [running, setRunning] = useState(false);
  const [activeStep, setActiveStep] = useState(-1);
  const [hitMask, setHitMask] = useState<Record<number, boolean>>({});
  const [hitsTotal, setHitsTotal] = useState(0);
  const [expectedTotal, setExpectedTotal] = useState(0);

  const pattern = useMemo(
    () => STRUM_PATTERNS.find((p) => p.id === patternId) ?? STRUM_PATTERNS[0],
    [patternId]
  );

  const bpmRef = useRef(bpm);
  const grooveRef = useRef(groove);
  const demoRef = useRef(demoSound);
  const volRef = useRef(settings.metronomeVolume);
  const lastOnsetIdRef = useRef(frame.onsetId);
  const hitStepRef = useRef(-1);
  const activeStepRef = useRef(-1);
  const ctxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);

  bpmRef.current = bpm;
  grooveRef.current = groove;
  demoRef.current = demoSound;
  volRef.current = settings.metronomeVolume;

  const playableStrings = useMemo(
    () => chord.fingering.filter((f) => f.fret >= 0),
    [chord]
  );

  const playStrumDemo = (action: StrumAction) => {
    if (action === '-' || !demoRef.current) return;
    if (action === 'X') {
      // Short muted percussive slap
      if (ctxRef.current) {
        triggerDrumVoice(ctxRef.current, ctxRef.current.currentTime, 'rim', 0.65, volRef.current);
      }
      return;
    }
    const ordered =
      action === 'D' ? playableStrings : [...playableStrings].reverse();
    ordered.forEach((f, idx) => {
      window.setTimeout(() => {
        playFretNote(
          f.string,
          f.fret,
          settings.referenceVolume * (action === 'D' ? 0.36 : 0.25),
          preset.synthTimbre,
          effectiveOffset
        );
      }, idx * 14);
    });
  };

  // Таймер живёт дольше одного рендера: аккорд, громкость и строй берём свежие
  const playStrumDemoRef = useRef(playStrumDemo);
  playStrumDemoRef.current = playStrumDemo;

  // Stop cleanly on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (ctxRef.current) {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, []);

  // Reset step mask on pattern change
  useEffect(() => {
    setBpm(pattern.defaultBpm);
    setHitMask({});
    setHitsTotal(0);
    setExpectedTotal(0);
    setActiveStep(-1);
  }, [pattern.id, pattern.defaultBpm]);

  // Dynamic step-by-step scheduler (changes BPM & groove seamlessly on the fly!)
  useEffect(() => {
    if (!running) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setActiveStep(-1);
      activeStepRef.current = -1;
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!ctxRef.current || ctxRef.current.state === 'closed') {
      ctxRef.current = new AudioCtx();
    }
    if (ctxRef.current.state === 'suspended') {
      void ctxRef.current.resume();
    }

    let stepIdx = 0;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const cur = stepIdx % pattern.steps.length;
      if (cur === 0) {
        setHitMask({});
      }
      activeStepRef.current = cur;
      hitStepRef.current = -1;
      setActiveStep(cur);

      const action = pattern.steps[cur];
      if (action !== '-') {
        setExpectedTotal((e) => e + 1);
      }

      // Play drum groove / click
      if (ctxRef.current) {
        if (grooveRef.current === 'click') {
          if (cur % 2 === 0) {
            triggerDrumVoice(
              ctxRef.current,
              ctxRef.current.currentTime,
              cur === 0 ? 'rim' : 'hihat',
              cur === 0 ? 0.85 : 0.55,
              volRef.current
            );
          }
        } else {
          const hits = getPatternHitsForStep(
            grooveRef.current,
            // Блюз записан триолями: восьмую переводим в шаг триольной сетки (свинг)
            grooveRef.current === 'blues'
              ? Math.floor(stepIdx / 2) * 3 + (stepIdx % 2 === 1 ? 2 : 0)
              : stepIdx
          );
          for (const h of hits) {
            triggerDrumVoice(
              ctxRef.current,
              ctxRef.current.currentTime,
              h.voice,
              h.velocity,
              volRef.current
            );
          }
        }
      }

      playStrumDemoRef.current(action);

      stepIdx += 1;
      const eighthMs = Math.round((60 / Math.max(35, bpmRef.current)) * 500);
      timerRef.current = window.setTimeout(tick, eighthMs);
    };

    tick();

    return () => {
      cancelled = true;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [running, pattern]);

  // Live microphone strum attack detection!
  useEffect(() => {
    if (frame.onsetId === lastOnsetIdRef.current) return;
    lastOnsetIdRef.current = frame.onsetId;

    if (!running || !connected) return;
    const step = activeStepRef.current;
    if (step < 0 || hitStepRef.current === step || pattern.steps[step] === '-') return;
    hitStepRef.current = step;
    setHitsTotal((h) => h + 1);
    setHitMask((m) => ({ ...m, [step]: true }));
  }, [frame.onsetId, running, connected, pattern]);

  const rhythmPct =
    expectedTotal > 0 ? Math.min(100, Math.round((hitsTotal / expectedTotal) * 100)) : null;

  return (
    <div className="rounded-3xl border border-slate-800 bg-slate-900/80 p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">
            Тренажёр боя правой руки (аккорд {chord.name})
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">{pattern.description}</p>
          {connected && (
            <p className="text-[11px] text-amber-200/90 mt-1">
              Наденьте наушники: иначе микрофон услышит барабаны и пример из динамиков и засчитает их за ваши удары.
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!connected && (
            <button
              onClick={onConnect}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-300 cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5" />
              Включить микрофон
            </button>
          )}
          <button
            onClick={() => {
              if (!running) {
                setHitsTotal(0);
                setExpectedTotal(0);
                setHitMask({});
              }
              setRunning((r) => !r);
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-black transition cursor-pointer ${
              running
                ? 'bg-rose-500/20 border border-rose-500/40 text-rose-200'
                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/25'
            }`}
          >
            {running ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                Стоп
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                Запустить бой
              </>
            )}
          </button>
        </div>
      </div>

      {/* Pattern picker */}
      <div className="flex flex-wrap gap-2">
        {STRUM_PATTERNS.map((p) => (
          <button
            key={p.id}
            onClick={() => setPatternId(p.id)}
            className={`rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
              patternId === p.id
                ? 'border-emerald-400 bg-emerald-500/20 text-white'
                : 'border-slate-800 bg-slate-950/75 text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="font-bold">{p.name}</div>
            <div className="text-[10px] text-emerald-300/80">{p.badge}</div>
          </button>
        ))}
      </div>

      {/* Big Animated Strumming Arrows Visualizer */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-5 space-y-3">
        <div
          className="grid gap-2 sm:gap-3"
          style={{ gridTemplateColumns: `repeat(${pattern.steps.length}, minmax(0, 1fr))` }}
        >
          {pattern.steps.map((act, idx) => {
            const isNow = activeStep === idx;
            const isHit = Boolean(hitMask[idx]);
            return (
              <div
                key={idx}
                className={`rounded-2xl border-2 py-4 flex flex-col items-center justify-center transition-all duration-75 ${
                  isNow
                    ? act === '-'
                      ? 'border-slate-500 bg-slate-800/60 scale-105'
                      : 'border-emerald-300 bg-emerald-500 text-slate-950 scale-110 shadow-xl shadow-emerald-500/35'
                    : isHit
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                      : act === '-'
                        ? 'border-slate-800/70 bg-slate-950 text-slate-600'
                        : 'border-slate-800 bg-slate-900 text-white'
                }`}
              >
                <span className="text-2xl sm:text-4xl font-black leading-none">
                  {act === 'D' ? '↓' : act === 'U' ? '↑' : act === 'X' ? '✕' : '·'}
                </span>
                <span className="mt-1.5 text-[10px] font-bold uppercase opacity-80">
                  {act === 'D' ? 'Вниз' : act === 'U' ? 'Вверх' : act === 'X' ? 'Глуш.' : 'проп.'}
                </span>
                <span className="mt-1 text-[11px] font-mono font-bold opacity-65">
                  {pattern.counts[idx]}
                </span>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-slate-300">
              <span>Темп:</span>
              <input
                type="range"
                min={40}
                max={140}
                value={bpm}
                onChange={(e) => setBpm(Number(e.target.value))}
                className="w-28 accent-emerald-400"
              />
              <span className="font-mono font-black text-white w-16">{bpm} BPM</span>
            </label>

            <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-1">
              <Drum className="w-3.5 h-3.5 text-sky-400" />
              <select
                value={groove}
                onChange={(e) => setGroove(e.target.value as DrumPatternId)}
                className="bg-transparent text-slate-200 font-semibold focus:outline-none cursor-pointer"
              >
                {DRUM_PATTERNS.map((p) => (
                  <option key={p.id} value={p.id} className="bg-slate-900">
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={demoSound}
                onChange={(e) => setDemoSound(e.target.checked)}
                className="accent-emerald-400"
              />
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Звук-подсказка гитары</span>
            </label>
          </div>

          {connected && rhythmPct !== null && (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-1 font-bold text-emerald-300">
              {rhythmPct >= 75 ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Activity className="w-3.5 h-3.5" />
              )}
              Попаданий в ритм: {rhythmPct}%
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
