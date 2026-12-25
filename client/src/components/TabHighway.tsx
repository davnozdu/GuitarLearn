import React from 'react';
import type { NoteStep } from '../../../shared/types';
import {
  FINGER_INFO,
  STANDARD_STRINGS,
  fretToNoteName,
  type TuningOffset,
} from '../audio/musicTheory';
import { useIsPhone } from '../useDevice';

export interface TabHighwayProps {
  steps: NoteStep[];
  stepIndex: number;
  active?: boolean;
  isMatched?: boolean;
  holdProgress?: number;
  semitoneOffset?: TuningOffset;
  /** Optional A-B loop range [startIdx, endIdx] inclusive */
  loopRange?: [number, number] | null;
  /** 0..1 opacity for upcoming hints (Memory Mode) */
  hintOpacity?: number;
  /** Hide target/upcoming hints completely (Memory Mode stage 3) */
  hideHints?: boolean;
  /** Click handler on any visible note pill */
  onSelectStep?: (idx: number) => void;
  compact?: boolean;
}

export const TabHighway: React.FC<TabHighwayProps> = ({
  steps,
  stepIndex,
  active = false,
  isMatched = false,
  holdProgress = 0,
  semitoneOffset = 0,
  loopRange = null,
  hintOpacity = 1,
  hideHints = false,
  onSelectStep,
  compact = false,
}) => {
  const isPhone = useIsPhone();
  if (steps.length === 0) return null;

  const width = isPhone ? 500 : 1000;
  const height = compact ? 132 : 152;
  const padTop = 20;
  const padBottom = 18;
  const trackHeight = height - padTop - padBottom;
  const playLineX = 165;
  const stepSpacing = 88; // horizontal spacing between consecutive notes

  const stringY = (s: number) => padTop + ((s - 1) / 5) * trackHeight;

  // Render a comfortable sliding window around current stepIndex
  const windowStart = Math.max(0, stepIndex - 2);
  const windowEnd = Math.min(steps.length - 1, stepIndex + 10);

  const visibleIndices: number[] = [];
  for (let i = windowStart; i <= windowEnd; i++) {
    visibleIndices.push(i);
  }

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-950/85 px-2 py-1.5 shadow-inner">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none"
        role="img"
        aria-label="Бегущая табулатура (Note Highway)"
      >
        <defs>
          <linearGradient id="highwayBg" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="rgba(16,185,129,0.03)" />
            <stop offset="16%" stopColor="rgba(16,185,129,0.12)" />
            <stop offset="22%" stopColor="rgba(15,23,42,0)" />
            <stop offset="100%" stopColor="rgba(15,23,42,0)" />
          </linearGradient>
          <linearGradient id="playLineGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(52,211,153,0.15)" />
            <stop offset="50%" stopColor="rgba(52,211,153,0.95)" />
            <stop offset="100%" stopColor="rgba(52,211,153,0.15)" />
          </linearGradient>
          <filter id="tabGlow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Subtle hit-zone wash */}
        <rect x={0} y={0} width={width} height={height} fill="url(#highwayBg)" />

        {/* Left label: TAB */}
        <g fill="#64748b" fontSize="11" fontWeight="800" textAnchor="middle">
          <text x={20} y={height * 0.34}>T</text>
          <text x={20} y={height * 0.54}>A</text>
          <text x={20} y={height * 0.74}>B</text>
        </g>

        {/* 6 Horizontal TAB lines */}
        {STANDARD_STRINGS.map((str) => {
          const y = stringY(str.stringNumber);
          const isTargetStr = steps[stepIndex]?.string === str.stringNumber;
          return (
            <g key={`tab-str-${str.stringNumber}`}>
              <text
                x={44}
                y={y + 4}
                textAnchor="middle"
                fill={isTargetStr && !hideHints ? '#34d399' : '#64748b'}
                fontSize="10.5"
                fontWeight="800"
              >
                {str.stringNumber}
              </text>
              <line
                x1={58}
                y1={y}
                x2={width - 14}
                y2={y}
                stroke={
                  isTargetStr && !hideHints
                    ? 'rgba(52,211,153,0.45)'
                    : 'rgba(148,163,184,0.22)'
                }
                strokeWidth={str.stringNumber >= 4 ? 1.6 : 1.15}
              />
            </g>
          );
        })}

        {/* Vertical measure barlines every 4 notes */}
        {visibleIndices.map((idx) => {
          if (idx === 0 || idx % 4 !== 0) return null;
          const x = playLineX + (idx - stepIndex) * stepSpacing - stepSpacing * 0.5;
          if (x < 62 || x > width - 16) return null;
          return (
            <line
              key={`bar-${idx}`}
              x1={x}
              y1={padTop - 4}
              x2={x}
              y2={height - padBottom + 4}
              stroke="rgba(148,163,184,0.18)"
              strokeWidth={1.2}
              strokeDasharray="3 3"
            />
          );
        })}

        {/* A-B Loop Highlight Band */}
        {loopRange && (() => {
          const [ls, le] = loopRange;
          const x1 = Math.max(58, playLineX + (ls - stepIndex) * stepSpacing - 24);
          const x2 = Math.min(width - 14, playLineX + (le - stepIndex) * stepSpacing + 24);
          if (x2 <= x1) return null;
          return (
            <rect
              x={x1}
              y={padTop - 8}
              width={x2 - x1}
              height={trackHeight + 16}
              rx={8}
              fill="rgba(168,85,247,0.09)"
              stroke="rgba(192,132,252,0.35)"
              strokeWidth={1}
            />
          );
        })()}

        {/* Glowing Play / Hit Line */}
        <line
          x1={playLineX}
          y1={8}
          x2={playLineX}
          y2={height - 8}
          stroke={isMatched ? '#34d399' : 'url(#playLineGrad)'}
          strokeWidth={isMatched ? 3.5 : 2.5}
          filter={active ? 'url(#tabGlow)' : undefined}
        />
        <text
          x={playLineX}
          y={12}
          textAnchor="middle"
          fill="#6ee7b7"
          fontSize="8.5"
          fontWeight="800"
        >
          ИГРАЙ
        </text>

        {/* Gliding Tab Note Pills */}
        {!hideHints ? (
          <g opacity={hintOpacity}>
            {visibleIndices.map((idx) => {
              const step = steps[idx];
              const delta = idx - stepIndex;
              const x = playLineX + delta * stepSpacing;
              const y = stringY(step.string);
              const fInfo = FINGER_INFO[step.finger];
              const isCurrent = delta === 0;
              const isPast = delta < 0;
              const pillOpacity = isPast ? 0.25 : isCurrent ? 1 : Math.max(0.42, 1 - delta * 0.065);
              const noteName = fretToNoteName(step.string, step.fret, semitoneOffset);

              return (
                <g
                  key={`tab-note-${idx}`}
                  className={onSelectStep ? 'cursor-pointer' : undefined}
                  style={{
                    transform: `translate(${x}px, ${y}px)`,
                    transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                  opacity={pillOpacity}
                  onClick={() => onSelectStep?.(idx)}
                >
                  {/* Hold-progress halo on current note */}
                  {isCurrent && holdProgress > 0.02 && (
                    <circle
                      cx={0}
                      cy={0}
                      r={18}
                      fill="none"
                      stroke="#34d399"
                      strokeWidth={3}
                      strokeDasharray={2 * Math.PI * 18}
                      strokeDashoffset={2 * Math.PI * 18 * (1 - holdProgress)}
                      transform="rotate(-90)"
                    />
                  )}

                  {/* Pulse ring when waiting on current note */}
                  {isCurrent && active && !isMatched && (
                    <circle
                      cx={0}
                      cy={0}
                      r={16}
                      fill="none"
                      stroke={fInfo.color}
                      strokeWidth={1.8}
                      className="fret-pulse-ring"
                    />
                  )}

                  {/* Rounded pill showing fret number */}
                  <rect
                    x={isCurrent ? -16 : -13}
                    y={isCurrent ? -12 : -10}
                    width={isCurrent ? 32 : 26}
                    height={isCurrent ? 24 : 20}
                    rx={isCurrent ? 12 : 10}
                    fill={isCurrent && isMatched ? '#10b981' : isCurrent ? fInfo.color : '#0f172a'}
                    stroke={isCurrent ? '#ffffff' : fInfo.color}
                    strokeWidth={isCurrent ? 2.2 : 1.7}
                    filter={isCurrent ? 'url(#tabGlow)' : undefined}
                  />

                  <text
                    x={0}
                    y={isCurrent ? 4.5 : 4}
                    textAnchor="middle"
                    fill={isCurrent ? '#020617' : '#f8fafc'}
                    fontSize={isCurrent ? '13' : '11.5'}
                    fontWeight="900"
                  >
                    {step.fret}
                  </text>

                  {/* Tiny note label underneath current & next 2 notes */}
                  {delta >= 0 && delta <= 3 && (
                    <text
                      x={0}
                      y={isCurrent ? 23 : 20}
                      textAnchor="middle"
                      fill={isCurrent ? '#a7f3d0' : '#94a3b8'}
                      fontSize="8.5"
                      fontWeight="700"
                    >
                      {noteName}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        ) : (
          <text
            x={width / 2 + 50}
            y={height / 2 + 4}
            textAnchor="middle"
            fill="#a855f7"
            fontSize="13"
            fontWeight="700"
            opacity={0.85}
          >
            🧠 Режим запоминания: играйте по памяти (подсказка появится при ошибке или паузе &gt;3 сек)
          </text>
        )}
      </svg>
    </div>
  );
};
