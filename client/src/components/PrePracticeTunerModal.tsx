import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Volume2,
  Mic,
  ArrowRight,
  SkipForward,
  X,
  RotateCcw,
} from 'lucide-react';
import type { TuningPresetId } from '../../../shared/types';
import {
  getStringsForOffset,
  centsBetweenFrequencies,
  type GuitarStringDef,
} from '../audio/musicTheory';
import type { PitchFrame } from '../audio/pitchEngine';
import type { SynthTimbre } from '../audio/instrumentPresets';
import { playGuitarNote, playSuccessPing } from '../audio/synth';

interface PrePracticeTunerModalProps {
  open: boolean;
  frame: PitchFrame;
  connected: boolean;
  referenceVolume: number;
  synthTimbre: SynthTimbre;
  semitoneOffset?: number;
  tuningPreset?: TuningPresetId;
  tuningLabel?: string;
  onConnect: () => void;
  onComplete: () => void;
  onSkip: () => void;
  onClose: () => void;
}

export const PrePracticeTunerModal: React.FC<PrePracticeTunerModalProps> = ({
  open,
  frame,
  connected,
  referenceVolume,
  synthTimbre,
  semitoneOffset = 0,
  tuningPreset = 'standard',
  tuningLabel = 'E–A–D–G–B–e (стандарт)',
  onConnect,
  onComplete,
  onSkip,
  onClose,
}) => {
  const strings = useMemo(
    () => getStringsForOffset(semitoneOffset, tuningPreset),
    [semitoneOffset, tuningPreset]
  );
  const tuningOrder: GuitarStringDef[] = useMemo(
    () => [...strings].reverse(),
    [strings]
  );

  const [currentIdx, setCurrentIdx] = useState(0);
  const [tunedStrings, setTunedStrings] = useState<number[]>([]);
  const [holdProgress, setHoldProgress] = useState(0);

  const holdStartRef = useRef<number | null>(null);
  const cooldownUntilRef = useRef<number>(0);

  useEffect(() => {
    if (open) {
      setCurrentIdx(0);
      setTunedStrings([]);
      setHoldProgress(0);
      holdStartRef.current = null;
      cooldownUntilRef.current = 0;
    }
  }, [open, semitoneOffset]);

  const targetString = tuningOrder[currentIdx] ?? tuningOrder[0];
  const allTuned = tunedStrings.length === tuningOrder.length;

  const centsOff = useMemo(() => {
    if (!frame.frequency || !targetString) return null;
    return Math.round(
      centsBetweenFrequencies(frame.frequency, targetString.frequency)
    );
  }, [frame.frequency, targetString]);

  const isInTuneNow =
    open &&
    connected &&
    !allTuned &&
    centsOff !== null &&
    Math.abs(centsOff) <= 7 &&
    frame.clarity >= 0.72;

  useEffect(() => {
    if (!open || !connected || allTuned) return;
    const now = frame.timestamp || performance.now();
    if (now < cooldownUntilRef.current) return;

    if (isInTuneNow) {
      if (holdStartRef.current === null) holdStartRef.current = now;
      const heldMs = now - holdStartRef.current;
      const neededMs = 420;
      setHoldProgress(Math.min(1, heldMs / neededMs));

      if (heldMs >= neededMs) {
        holdStartRef.current = null;
        setHoldProgress(0);
        cooldownUntilRef.current = now + 500;
        playSuccessPing(referenceVolume * 0.7);

        const sNum = targetString.stringNumber;
        setTunedStrings((prev) => {
          const next = prev.includes(sNum) ? prev : [...prev, sNum];
          // Advance to next untuned string automatically
          const nextUntunedIdx = tuningOrder.findIndex(
            (s) => !next.includes(s.stringNumber)
          );
          if (nextUntunedIdx !== -1) {
            setCurrentIdx(nextUntunedIdx);
          }
          return next;
        });
      }
    } else {
      holdStartRef.current = null;
      setHoldProgress(0);
    }
  }, [
    open,
    connected,
    allTuned,
    isInTuneNow,
    frame.timestamp,
    targetString.stringNumber,
    referenceVolume,
    tuningOrder,
  ]);

  if (!open) return null;

  const clampedCents = centsOff === null ? 0 : Math.max(-50, Math.min(50, centsOff));
  const needleX = 160 + (clampedCents / 50) * 125;

  // Peg layout on headstock: left side (top->bottom): 4(D), 5(A), 6(E); right side (top->bottom): 3(G), 2(B), 1(e)
  const leftPegs = [4, 5, 6];
  const rightPegs = [3, 2, 1];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-3 sm:p-4 overflow-y-auto">
      <div className="relative w-full max-w-2xl rounded-3xl border border-slate-700/80 bg-slate-900 p-5 sm:p-6 shadow-2xl shadow-black/70 space-y-5 my-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/15 border border-sky-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300">
              Проверка строя: {tuningLabel}
            </div>
            <h2 className="mt-1.5 text-xl sm:text-2xl font-black text-white">
              {allTuned
                ? '🎸 Гитара идеально настроена!'
                : `Настройте ${targetString.stringNumber}-ю струну (${targetString.name})`}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {allTuned
                ? 'Все 6 струн звучат точно — можно начинать занятие.'
                : 'Дёрните струну и покрутите подсвеченный колок, пока индикатор не станет зелёным.'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 6-String Progress Bar */}
        <div className="grid grid-cols-6 gap-1.5">
          {tuningOrder.map((s, idx) => {
            const isTuned = tunedStrings.includes(s.stringNumber);
            const isCurr = !allTuned && idx === currentIdx;
            return (
              <button
                key={s.stringNumber}
                onClick={() => setCurrentIdx(idx)}
                className={`rounded-xl border py-2 px-1 text-center transition cursor-pointer ${
                  isTuned
                    ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                    : isCurr
                      ? 'border-sky-400 bg-sky-500/20 text-white scale-105 shadow-md shadow-sky-500/20'
                      : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-[10px] opacity-80">{s.stringNumber}-я</div>
                <div className="text-sm font-black flex items-center justify-center gap-0.5">
                  {s.name}
                  {isTuned && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                </div>
              </button>
            );
          })}
        </div>

        {/* Main Tuning Visual: Headstock + Live Meter */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center rounded-2xl border border-slate-800 bg-slate-950/75 p-4">
          {/* Interactive Guitar Headstock SVG */}
          <div className="sm:col-span-5 flex justify-center">
            <svg viewBox="0 0 200 205" className="w-44 h-44 select-none">
              {/* Headstock silhouette */}
              <path
                d="M 62 18 Q 100 6 138 18 L 130 165 L 122 195 L 78 195 L 70 165 Z"
                fill="#291910"
                stroke="#573927"
                strokeWidth="2.5"
              />
              {/* Nut */}
              <rect x="74" y="162" width="52" height="7" rx="2" fill="#e2e8f0" />

              {/* Left tuning pegs: 4, 5, 6 */}
              {leftPegs.map((sNum, i) => {
                const y = 44 + i * 42;
                const isCurr = !allTuned && targetString.stringNumber === sNum;
                const isTuned = tunedStrings.includes(sNum);
                const def = strings.find((s) => s.stringNumber === sNum)!;
                return (
                  <g
                    key={sNum}
                    className="cursor-pointer"
                    onClick={() =>
                      setCurrentIdx(tuningOrder.findIndex((x) => x.stringNumber === sNum))
                    }
                  >
                    <line
                      x1="44"
                      y1={y}
                      x2="74"
                      y2={y}
                      stroke={isCurr ? '#38bdf8' : '#64748b'}
                      strokeWidth="4"
                    />
                    <circle
                      cx="32"
                      cy={y}
                      r={isCurr ? 16 : 13}
                      fill={
                        isTuned ? '#10b981' : isCurr ? '#0ea5e9' : '#1e293b'
                      }
                      stroke={isCurr ? '#ffffff' : '#475569'}
                      strokeWidth={isCurr ? 2.5 : 1.5}
                    />
                    <text
                      x="32"
                      y={y + 4}
                      textAnchor="middle"
                      fill={isTuned || isCurr ? '#020617' : '#cbd5e1'}
                      fontSize="11"
                      fontWeight="900"
                    >
                      {def.name}
                    </text>
                  </g>
                );
              })}

              {/* Right tuning pegs: 3, 2, 1 */}
              {rightPegs.map((sNum, i) => {
                const y = 44 + i * 42;
                const isCurr = !allTuned && targetString.stringNumber === sNum;
                const isTuned = tunedStrings.includes(sNum);
                const def = strings.find((s) => s.stringNumber === sNum)!;
                return (
                  <g
                    key={sNum}
                    className="cursor-pointer"
                    onClick={() =>
                      setCurrentIdx(tuningOrder.findIndex((x) => x.stringNumber === sNum))
                    }
                  >
                    <line
                      x1="126"
                      y1={y}
                      x2="156"
                      y2={y}
                      stroke={isCurr ? '#38bdf8' : '#64748b'}
                      strokeWidth="4"
                    />
                    <circle
                      cx="168"
                      cy={y}
                      r={isCurr ? 16 : 13}
                      fill={
                        isTuned ? '#10b981' : isCurr ? '#0ea5e9' : '#1e293b'
                      }
                      stroke={isCurr ? '#ffffff' : '#475569'}
                      strokeWidth={isCurr ? 2.5 : 1.5}
                    />
                    <text
                      x="168"
                      y={y + 4}
                      textAnchor="middle"
                      fill={isTuned || isCurr ? '#020617' : '#cbd5e1'}
                      fontSize="11"
                      fontWeight="900"
                    >
                      {def.name}
                    </text>
                  </g>
                );
              })}

              {/* Strings running down neck */}
              {[6, 5, 4, 3, 2, 1].map((sNum, idx) => {
                const x = 80 + idx * 8;
                const isCurr = !allTuned && targetString.stringNumber === sNum;
                const isTuned = tunedStrings.includes(sNum);
                return (
                  <line
                    key={sNum}
                    x1={x}
                    y1={165}
                    x2={x}
                    y2={200}
                    stroke={isTuned ? '#34d399' : isCurr ? '#38bdf8' : '#94a3b8'}
                    strokeWidth={isCurr ? 2.6 : 1.4}
                  />
                );
              })}
            </svg>
          </div>

          {/* Live Pitch Bar & Instruction */}
          <div className="sm:col-span-7 space-y-4 text-center sm:text-left">
            {!connected ? (
              <div className="space-y-3 py-4 text-center">
                <p className="text-sm text-slate-300">
                  Включите микрофон или USB-гитару, чтобы проверить строй.
                </p>
                <button
                  onClick={onConnect}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  <Mic className="w-4 h-4" />
                  Включить микрофон / USB
                </button>
              </div>
            ) : allTuned ? (
              <div className="space-y-3 py-4 text-center">
                <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
                <div className="text-base font-bold text-emerald-300">
                  Отлично! Все 6 струн в строе (440 Гц)
                </div>
                <button
                  onClick={() => {
                    setTunedStrings([]);
                    setCurrentIdx(0);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Перепроверить ещё раз
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-3xl font-black text-white">
                      {targetString.name}{' '}
                      <span className="text-base font-semibold text-slate-400">
                        • {targetString.ruName}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400">
                      Цель: {targetString.frequency.toFixed(1)} Гц
                      {frame.frequency ? ` • Сейчас: ${frame.frequency.toFixed(1)} Гц` : ''}
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      playGuitarNote(
                        targetString.frequency,
                        referenceVolume,
                        1.8,
                        synthTimbre
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer shrink-0"
                  >
                    <Volume2 className="w-4 h-4 text-emerald-400" />
                    Эталон
                  </button>
                </div>

                {/* Horizontal Cents Meter */}
                <div>
                  <svg viewBox="0 0 320 56" className="w-full">
                    <rect
                      x="25"
                      y="22"
                      width="270"
                      height="12"
                      rx="6"
                      fill="#1e293b"
                    />
                    {/* Green target zone */}
                    <rect
                      x="144"
                      y="18"
                      width="32"
                      height="20"
                      rx="6"
                      fill={isInTuneNow ? '#10b981' : '#064e3b'}
                      stroke="#34d399"
                      strokeWidth="1.2"
                    />
                    {/* Center line */}
                    <line
                      x1="160"
                      y1="14"
                      x2="160"
                      y2="42"
                      stroke="#a7f3d0"
                      strokeWidth="2"
                    />

                    {/* Live needle bubble */}
                    {centsOff !== null && (
                      <circle
                        cx={needleX}
                        cy="28"
                        r="11"
                        fill={
                          isInTuneNow
                            ? '#34d399'
                            : Math.abs(centsOff) <= 20
                              ? '#fbbf24'
                              : '#fb7185'
                        }
                        stroke="#ffffff"
                        strokeWidth="2.2"
                        style={{ transition: 'cx 75ms ease-out' }}
                      />
                    )}

                    <text x="25" y="52" fill="#94a3b8" fontSize="10">
                      Ниже (подтянуть ↑)
                    </text>
                    <text x="160" y="10" fill="#34d399" fontSize="10" fontWeight="700" textAnchor="middle">
                      Точно
                    </text>
                    <text x="295" y="52" fill="#94a3b8" fontSize="10" textAnchor="end">
                      Выше (ослабить ↓)
                    </text>
                  </svg>

                  {/* Hold-in-tune confirmation bar */}
                  {holdProgress > 0.02 && (
                    <div className="mt-1 h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-400 transition-all duration-75"
                        style={{ width: `${Math.round(holdProgress * 100)}%` }}
                      />
                    </div>
                  )}
                </div>

                {/* Big plain-Russian instruction */}
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-sm font-bold text-center ${
                    centsOff === null
                      ? 'border-slate-800 bg-slate-900 text-slate-300'
                      : isInTuneNow
                        ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-200'
                        : centsOff < 0
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                          : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                  }`}
                >
                  {centsOff === null
                    ? `Дёрните открытую ${targetString.stringNumber}-ю струну (${targetString.name})`
                    : isInTuneNow
                      ? '✓ Точно! Удерживайте секунду...'
                      : centsOff < -100
                        ? 'Струна сильно ниже — аккуратно подтягивайте колок ↑'
                        : centsOff < 0
                          ? `Ниже на ${Math.abs(centsOff)}c — чуть подтяните колок ↑`
                          : centsOff > 100
                            ? 'Струна сильно перетянута — ослабьте колок ↓'
                            : `Выше на +${centsOff}c — чуть ослабьте колок ↓`}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            onClick={onSkip}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
            Пропустить (уже настроена)
          </button>

          <button
            onClick={onComplete}
            className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition cursor-pointer ${
              allTuned
                ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/25'
                : 'bg-sky-500/20 border border-sky-500/40 text-sky-200 hover:bg-sky-500/30'
            }`}
          >
            {allTuned ? 'Начать занятие!' : 'Готово, перейти к занятию'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
