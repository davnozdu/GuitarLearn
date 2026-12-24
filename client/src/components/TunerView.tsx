import React, { useMemo, useState } from 'react';
import { Volume2, CheckCircle2 } from 'lucide-react';
import type { TuningPresetId } from '../../../shared/types';
import {
  getStringsForOffset,
  centsBetweenFrequencies,
  type GuitarStringDef,
} from '../audio/musicTheory';
import type { PitchFrame } from '../audio/pitchEngine';
import { playGuitarNote } from '../audio/synth';
import type { SynthTimbre } from '../audio/instrumentPresets';

interface TunerViewProps {
  frame: PitchFrame;
  connected: boolean;
  onConnect: () => void;
  referenceVolume: number;
  synthTimbre: SynthTimbre;
  semitoneOffset?: number;
  tuningPreset?: TuningPresetId;
  tuningLabel?: string;
  onOpenGuidedWizard?: () => void;
}

export const TunerView: React.FC<TunerViewProps> = ({
  frame,
  connected,
  onConnect,
  referenceVolume,
  synthTimbre,
  semitoneOffset = 0,
  tuningPreset = 'standard',
  tuningLabel = 'E–A–D–G–B–e (стандарт)',
  onOpenGuidedWizard,
}) => {
  const [lockedString, setLockedString] = useState<number | null>(null);
  const strings = useMemo(
    () => getStringsForOffset(semitoneOffset, tuningPreset),
    [semitoneOffset, tuningPreset]
  );

  const activeString: GuitarStringDef | null = useMemo(() => {
    if (lockedString !== null) {
      return strings.find((s) => s.stringNumber === lockedString) ?? null;
    }
    if (!frame.frequency) return null;
    let closest = strings[0];
    let minDiff = Infinity;
    for (const s of strings) {
      const diff = Math.abs(centsBetweenFrequencies(frame.frequency, s.frequency));
      if (diff < minDiff) {
        minDiff = diff;
        closest = s;
      }
    }
    return closest;
  }, [lockedString, frame.frequency, strings]);

  const centsOff = useMemo(() => {
    if (!frame.frequency || !activeString) return null;
    return Math.round(centsBetweenFrequencies(frame.frequency, activeString.frequency));
  }, [frame.frequency, activeString]);

  const clampedCents = centsOff === null ? 0 : Math.max(-50, Math.min(50, centsOff));
  const isInTune = centsOff !== null && Math.abs(centsOff) <= 6;

  // Needle angle (-65deg .. +65deg)
  const angle = (clampedCents / 50) * 62;

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-slate-800 bg-slate-900/75 p-6 text-center shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <div className="text-left">
            <h2 className="text-xl font-bold text-white">Гитарный тюнер</h2>
            <p className="text-xs text-slate-400">
              Строй: {tuningLabel} • 440 Гц
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onOpenGuidedWizard && (
              <button
                onClick={onOpenGuidedWizard}
                className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
              >
                Пошаговый мастер (6 → 1)
              </button>
            )}
            {lockedString !== null && (
              <button
                onClick={() => setLockedString(null)}
                className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/25 cursor-pointer"
              >
                Автоопределение струны
              </button>
            )}
          </div>
        </div>

        {/* Semicircle gauge */}
        <div className="relative mx-auto max-w-md pt-2">
          <svg viewBox="0 0 320 180" className="w-full">
            {/* Arc background */}
            <path
              d="M 35 160 A 125 125 0 0 1 285 160"
              fill="none"
              stroke="#1e293b"
              strokeWidth="16"
              strokeLinecap="round"
            />
            {/* Sweet spot center arc */}
            <path
              d="M 142 36 A 125 125 0 0 1 178 36"
              fill="none"
              stroke={isInTune ? '#10b981' : '#334155'}
              strokeWidth="16"
              strokeLinecap="round"
            />

            {/* Tick labels */}
            <text x="28" y="176" fill="#94a3b8" fontSize="11" textAnchor="middle">
              -50c
            </text>
            <text x="160" y="20" fill="#34d399" fontSize="12" fontWeight="700" textAnchor="middle">
              0
            </text>
            <text x="292" y="176" fill="#94a3b8" fontSize="11" textAnchor="middle">
              +50c
            </text>

            {/* Animated needle */}
            <g
              transform={`rotate(${centsOff === null ? 0 : angle} 160 160)`}
              style={{ transition: 'transform 90ms ease-out' }}
            >
              <line
                x1="160"
                y1="160"
                x2="160"
                y2="46"
                stroke={
                  centsOff === null
                    ? '#475569'
                    : isInTune
                      ? '#10b981'
                      : Math.abs(centsOff) <= 18
                        ? '#f59e0b'
                        : '#f43f5e'
                }
                strokeWidth="4"
                strokeLinecap="round"
              />
              <circle cx="160" cy="160" r="9" fill="#e2e8f0" />
            </g>
          </svg>

          <div className="-mt-6">
            <div className="text-4xl font-black tracking-tight text-white">
              {activeString ? activeString.name : '—'}
            </div>
            <div className="mt-1 text-sm text-slate-400">
              {activeString ? activeString.ruName : 'Дёрните любую струну'}
              {frame.frequency ? ` • ${frame.frequency.toFixed(1)} Гц` : ''}
            </div>

            <div className="mt-3 min-h-[32px] flex items-center justify-center">
              {!connected ? (
                <button
                  onClick={onConnect}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  Включить микрофон для настройки
                </button>
              ) : centsOff === null ? (
                <span className="text-sm text-slate-400">Слушаю гитару...</span>
              ) : isInTune ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-4 py-1 text-sm font-bold text-emerald-300 border border-emerald-500/40">
                  <CheckCircle2 className="w-4 h-4" />
                  Идеально настроено!
                </span>
              ) : centsOff < 0 ? (
                <span className="rounded-full bg-amber-500/15 px-4 py-1 text-sm font-semibold text-amber-300 border border-amber-500/30">
                  Ниже на {Math.abs(centsOff)} центов — подтяните колок ↑
                </span>
              ) : (
                <span className="rounded-full bg-rose-500/15 px-4 py-1 text-sm font-semibold text-rose-300 border border-rose-500/30">
                  Выше на {centsOff} центов — слегка ослабьте колок ↓
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 6 String reference cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[...strings].reverse().map((s) => {
          const isSelected = activeString?.stringNumber === s.stringNumber;
          const isLocked = lockedString === s.stringNumber;
          return (
            <div
              key={s.stringNumber}
              onClick={() =>
                setLockedString((prev) =>
                  prev === s.stringNumber ? null : s.stringNumber
                )
              }
              className={`rounded-2xl border p-4 transition cursor-pointer ${
                isSelected
                  ? isInTune
                    ? 'border-emerald-400 bg-emerald-500/15 shadow-lg shadow-emerald-500/15'
                    : 'border-sky-400 bg-sky-500/15'
                  : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-400">
                  {s.stringNumber}-я струна
                </span>
                {isLocked && (
                  <span className="rounded bg-sky-500/30 px-1.5 py-0.5 text-[10px] font-bold text-sky-200">
                    LOCK
                  </span>
                )}
              </div>
              <div className="mt-1 text-2xl font-black text-white">{s.name}</div>
              <div className="text-xs text-slate-400">{s.frequency.toFixed(1)} Гц</div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  playGuitarNote(s.frequency, referenceVolume, 1.6, synthTimbre);
                }}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                Послушать
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
