import React, { useEffect, useMemo, useState } from 'react';
import type { NoteStep } from '../../../shared/types';
import {
  FINGER_INFO,
  STANDARD_STRINGS,
  fretToMidi,
  fretToNoteName,
  type FretPosition,
} from '../audio/musicTheory';
import { playFretNote } from '../audio/synth';
import type { SynthTimbre } from '../audio/instrumentPresets';

export interface FretboardProps {
  /** Number of visible frets (e.g. 12 for classical/acoustic, 15 for electric) */
  fretCount?: number;
  /** Currently expected note in a lesson */
  targetStep?: NoteStep | null;
  /** Next upcoming note (subtle preview) */
  nextStep?: NoteStep | null;
  /** Live detected note position from microphone/USB */
  detectedPosition?: FretPosition | null;
  /** Whether the currently detected note matches the target cleanly */
  isMatched?: boolean;
  /** Whether the audio engine detects fret buzz / low clarity */
  isBuzzing?: boolean;
  /** 0..1 progress of holding the target note */
  holdProgress?: number;
  /** 0..1 live RMS volume for string vibration amplitude */
  signalRms?: number;
  /** Timestamp/counter bumped on every clean hit to trigger ripple animation */
  hitFlashKey?: number;
  /** Left-handed mirrored mode */
  leftHanded?: boolean;
  /** Show note names on dots */
  showNoteNames?: boolean;
  /** Optional scale pitch classes (0..11) to highlight on fretboard */
  scalePitchClasses?: number[];
  /** Optional scale root pitch class (0..11) */
  scaleRoot?: number;
  /** Optional static markers (e.g. for custom song editor or chord preview) */
  extraMarkers?: NoteStep[];
  /** Interactive click callback */
  onFretClick?: (stringNumber: 1 | 2 | 3 | 4 | 5 | 6, fret: number) => void;
  /** Sound volume when clicking frets */
  previewVolume?: number;
  /** Synthesized reference guitar timbre */
  synthTimbre?: SynthTimbre;
}

const INLAY_FRETS = [3, 5, 7, 9, 12, 15];

export const Fretboard: React.FC<FretboardProps> = ({
  fretCount = 12,
  targetStep = null,
  nextStep = null,
  detectedPosition = null,
  isMatched = false,
  isBuzzing = false,
  holdProgress = 0,
  signalRms = 0,
  hitFlashKey = 0,
  leftHanded = false,
  showNoteNames = true,
  scalePitchClasses = [],
  scaleRoot = -1,
  extraMarkers = [],
  onFretClick,
  previewVolume = 0.55,
  synthTimbre = 'steel',
}) => {
  // Smooth 60fps vibration phase for active string
  const [vibPhase, setVibPhase] = useState(0);
  const [clickedFlash, setClickedFlash] = useState<{
    string: number;
    fret: number;
    until: number;
  } | null>(null);

  const activeVibratingString =
    detectedPosition?.string ??
    (clickedFlash && clickedFlash.until > performance.now() ? clickedFlash.string : null);

  useEffect(() => {
    if (!activeVibratingString) return;
    let raf = 0;
    const tick = () => {
      setVibPhase((p) => (p + 0.85) % (Math.PI * 2));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [activeVibratingString]);

  const width = 980;
  const height = 276;
  const padTop = 36;
  const padBottom = 38;
  const boardTop = padTop;
  const boardHeight = height - padTop - padBottom;
  const openColWidth = 64;
  const nutWidth = 10;
  const boardStartX = leftHanded ? 24 : openColWidth + nutWidth;
  const boardWidth = width - openColWidth - nutWidth - 24;

  // Realistic slightly narrowing fret widths (guitar scale ratio)
  const fretBoundaries = useMemo(() => {
    const weights: number[] = [];
    for (let f = 1; f <= fretCount; f++) {
      weights.push(Math.pow(0.955, f - 1));
    }
    const total = weights.reduce((a, b) => a + b, 0);
    const xs: number[] = [0];
    let acc = 0;
    for (const w of weights) {
      acc += (w / total) * boardWidth;
      xs.push(acc);
    }
    return xs; // length fretCount + 1, relative to nut
  }, [fretCount, boardWidth]);

  const fretLineX = (fretIdx: number): number => {
    // fretIdx 0 is nut edge, 1..fretCount are fret wires
    const rel = fretBoundaries[fretIdx] ?? 0;
    return leftHanded ? boardStartX + boardWidth - rel : boardStartX + rel;
  };

  const fretCenterX = (fret: number): number => {
    if (fret === 0) {
      return leftHanded
        ? boardStartX + boardWidth + nutWidth + openColWidth / 2
        : openColWidth / 2;
    }
    const x1 = fretLineX(fret - 1);
    const x2 = fretLineX(fret);
    return (x1 + x2) / 2;
  };

  const stringY = (stringNumber: number): number => {
    // String 1 (thin E4) at top, String 6 (thick E2) at bottom (standard tab orientation)
    const idx = stringNumber - 1;
    const step = boardHeight / 5;
    return boardTop + idx * step;
  };

  const handleCellClick = (stringNumber: 1 | 2 | 3 | 4 | 5 | 6, fret: number) => {
    playFretNote(stringNumber, fret, previewVolume, synthTimbre);
    setClickedFlash({ string: stringNumber, fret, until: performance.now() + 550 });
    onFretClick?.(stringNumber, fret);
  };

  const nutX = leftHanded ? boardStartX + boardWidth : openColWidth;
  const scaleSet = useMemo(() => new Set(scalePitchClasses), [scalePitchClasses]);

  const holdRadius = 21;
  const holdCircumference = 2 * Math.PI * holdRadius;
  const holdOffset = holdCircumference * (1 - Math.max(0, Math.min(1, holdProgress)));

  return (
    <div className="w-full overflow-x-auto rounded-2xl border border-slate-800/90 bg-slate-900/75 p-2 sm:p-3 shadow-2xl shadow-black/40">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full min-w-[680px] select-none"
        role="img"
        aria-label="Интерактивный гриф гитары"
      >
        <defs>
          {/* Rich rosewood fretboard gradient */}
          <linearGradient id="rosewoodGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3c2418" />
            <stop offset="45%" stopColor="#2a170f" />
            <stop offset="100%" stopColor="#1e100a" />
          </linearGradient>

          {/* Subtle wood grain lines */}
          <pattern id="woodGrain" width="120" height="24" patternUnits="userSpaceOnUse">
            <path
              d="M0 6 Q 35 2, 70 7 T 120 6 M0 18 Q 45 22, 90 16 T 120 18"
              stroke="rgba(255,210,170,0.045)"
              strokeWidth="1.2"
              fill="none"
            />
          </pattern>

          {/* Metallic fret wire */}
          <linearGradient id="fretWire" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#64748b" />
            <stop offset="50%" stopColor="#e2e8f0" />
            <stop offset="100%" stopColor="#475569" />
          </linearGradient>

          {/* Nut ivory gradient */}
          <linearGradient id="nutGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#cbd5e1" />
            <stop offset="50%" stopColor="#f8fafc" />
            <stop offset="100%" stopColor="#94a3b8" />
          </linearGradient>

          {/* Glow filter for active notes */}
          <filter id="noteGlow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Open-string header label */}
        <text
          x={fretCenterX(0)}
          y={20}
          textAnchor="middle"
          fill="#94a3b8"
          fontSize="11"
          fontWeight="600"
        >
          Откр.
        </text>

        {/* Fretboard body */}
        <rect
          x={boardStartX}
          y={boardTop - 10}
          width={boardWidth}
          height={boardHeight + 20}
          rx={8}
          fill="url(#rosewoodGrad)"
          stroke="#4b2f21"
          strokeWidth="1.5"
        />
        <rect
          x={boardStartX}
          y={boardTop - 10}
          width={boardWidth}
          height={boardHeight + 20}
          rx={8}
          fill="url(#woodGrain)"
        />

        {/* Nut */}
        <rect
          x={nutX}
          y={boardTop - 11}
          width={nutWidth}
          height={boardHeight + 22}
          rx={3}
          fill="url(#nutGrad)"
        />

        {/* Fret wires & fret numbers */}
        {Array.from({ length: fretCount }, (_, i) => i + 1).map((fret) => {
          const xWire = fretLineX(fret);
          const xCenter = fretCenterX(fret);
          const isInlay = INLAY_FRETS.includes(fret);
          return (
            <g key={`fret-${fret}`}>
              <rect
                x={xWire - 1.5}
                y={boardTop - 9}
                width={3}
                height={boardHeight + 18}
                fill="url(#fretWire)"
                opacity={0.9}
              />

              {/* Mother-of-pearl inlays */}
              {isInlay && fret !== 12 && (
                <circle
                  cx={xCenter}
                  cy={boardTop + boardHeight / 2}
                  r={7}
                  fill="#e2e8f0"
                  opacity={0.22}
                />
              )}
              {fret === 12 && (
                <>
                  <circle
                    cx={xCenter}
                    cy={boardTop + boardHeight * 0.28}
                    r={6.5}
                    fill="#e2e8f0"
                    opacity={0.25}
                  />
                  <circle
                    cx={xCenter}
                    cy={boardTop + boardHeight * 0.72}
                    r={6.5}
                    fill="#e2e8f0"
                    opacity={0.25}
                  />
                </>
              )}

              {/* Fret number */}
              <text
                x={xCenter}
                y={height - 10}
                textAnchor="middle"
                fill={isInlay ? '#e2e8f0' : '#64748b'}
                fontSize={isInlay ? '12.5' : '11.5'}
                fontWeight={isInlay ? '700' : '500'}
              >
                {fret}
              </text>
            </g>
          );
        })}

        {/* Scale overlay dots (optional in FreePlay) */}
        {scaleSet.size > 0 &&
          STANDARD_STRINGS.map((str) =>
            Array.from({ length: fretCount + 1 }, (_, fret) => {
              const midi = fretToMidi(str.stringNumber, fret);
              const pc = ((midi % 12) + 12) % 12;
              if (!scaleSet.has(pc)) return null;
              const isRoot = pc === scaleRoot;
              return (
                <circle
                  key={`scale-${str.stringNumber}-${fret}`}
                  cx={fretCenterX(fret)}
                  cy={stringY(str.stringNumber)}
                  r={isRoot ? 10 : 7.5}
                  fill={isRoot ? 'rgba(16,185,129,0.28)' : 'rgba(56,189,248,0.18)'}
                  stroke={isRoot ? '#34d399' : '#38bdf8'}
                  strokeWidth={isRoot ? 1.8 : 1.1}
                />
              );
            })
          )}

        {/* Guitar Strings with live vibration */}
        {STANDARD_STRINGS.map((str) => {
          const y = stringY(str.stringNumber);
          const isVib = activeVibratingString === str.stringNumber;
          const amp = isVib
            ? Math.min(7.5, Math.max(2.2, signalRms * 55 + 2.2)) * Math.sin(vibPhase)
            : 0;
          const xStart = leftHanded ? boardStartX : openColWidth + nutWidth / 2;
          const xEnd = leftHanded ? boardStartX + boardWidth + nutWidth / 2 : width - 24;
          const xMid = (xStart + xEnd) / 2;

          const strokeColor = isVib
            ? isMatched
              ? '#34d399'
              : isBuzzing
                ? '#fbbf24'
                : '#7dd3fc'
            : str.stringNumber >= 4
              ? '#d6b48c'
              : '#cbd5e1';

          return (
            <g key={`string-${str.stringNumber}`}>
              {/* String label on open-string side */}
              <text
                x={leftHanded ? width - 12 : 12}
                y={y + 4}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="11"
                fontWeight="700"
              >
                {str.stringNumber}
              </text>

              {/* Subtle shadow */}
              <line
                x1={xStart}
                y1={y + 2}
                x2={xEnd}
                y2={y + 2}
                stroke="rgba(0,0,0,0.45)"
                strokeWidth={str.gauge}
              />

              {/* Vibrating string path */}
              <path
                d={`M ${xStart} ${y} Q ${xMid} ${y + amp} ${xEnd} ${y}`}
                stroke={strokeColor}
                strokeWidth={str.gauge}
                fill="none"
                filter={isVib ? 'url(#noteGlow)' : undefined}
              />
            </g>
          );
        })}

        {/* Invisible clickable hit zones for every string & fret */}
        {STANDARD_STRINGS.map((str) =>
          Array.from({ length: fretCount + 1 }, (_, fret) => {
            const cx = fretCenterX(fret);
            const cy = stringY(str.stringNumber);
            const cellW =
              fret === 0
                ? openColWidth - 6
                : Math.abs(fretLineX(fret) - fretLineX(fret - 1));
            return (
              <rect
                key={`hit-${str.stringNumber}-${fret}`}
                x={cx - cellW / 2}
                y={cy - 18}
                width={cellW}
                height={36}
                fill="transparent"
                className="cursor-pointer"
                onClick={() => handleCellClick(str.stringNumber, fret)}
              >
                <title>
                  Струна {str.stringNumber}, лад {fret} ({fretToNoteName(str.stringNumber, fret)}) — нажмите, чтобы послушать
                </title>
              </rect>
            );
          })
        )}

        {/* Extra static markers (e.g., song editor preview) */}
        {extraMarkers.map((m, idx) => {
          const cx = fretCenterX(m.fret);
          const cy = stringY(m.string);
          const fInfo = FINGER_INFO[m.finger];
          return (
            <g key={`extra-${idx}`} className="pointer-events-none" opacity={0.85}>
              <circle
                cx={cx}
                cy={cy}
                r={13}
                fill={fInfo.color}
                stroke="#0f172a"
                strokeWidth={2}
              />
              <text
                x={cx}
                y={cy + 4}
                textAnchor="middle"
                fill="#020617"
                fontSize="11.5"
                fontWeight="900"
              >
                {m.label ?? fInfo.short}
              </text>
            </g>
          );
        })}

        {/* Next upcoming step preview (ghost indicator) */}
        {nextStep &&
          (!targetStep ||
            nextStep.string !== targetStep.string ||
            nextStep.fret !== targetStep.fret) && (
            <g className="pointer-events-none" opacity={0.42}>
              <circle
                cx={fretCenterX(nextStep.fret)}
                cy={stringY(nextStep.string)}
                r={13}
                fill="none"
                stroke={FINGER_INFO[nextStep.finger].ring}
                strokeWidth={2}
                strokeDasharray="4 3"
              />
              <text
                x={fretCenterX(nextStep.fret)}
                y={stringY(nextStep.string) + 4}
                textAnchor="middle"
                fill="#e2e8f0"
                fontSize="11"
                fontWeight="700"
              >
                {FINGER_INFO[nextStep.finger].short}
              </text>
            </g>
          )}

        {/* Target note indicator with finger badge + hold progress ring */}
        {targetStep && (() => {
          const cx = fretCenterX(targetStep.fret);
          const cy = stringY(targetStep.string);
          const fInfo = FINGER_INFO[targetStep.finger];
          const noteLabel = fretToNoteName(targetStep.string, targetStep.fret);

          return (
            <g className="pointer-events-none">
              {/* Pulsing guide ring */}
              <circle
                cx={cx}
                cy={cy}
                r={18}
                fill="none"
                stroke={isMatched ? '#34d399' : fInfo.color}
                strokeWidth={2.5}
                className="fret-pulse-ring"
              />

              {/* Celebration burst on hit */}
              {hitFlashKey > 0 && (
                <circle
                  key={`burst-${hitFlashKey}`}
                  cx={cx}
                  cy={cy}
                  r={18}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth={4}
                  className="fret-hit-burst"
                />
              )}

              {/* Hold-progress radial ring */}
              {holdProgress > 0.02 && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={holdRadius}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth={4}
                  strokeLinecap="round"
                  strokeDasharray={holdCircumference}
                  strokeDashoffset={holdOffset}
                  transform={`rotate(-90 ${cx} ${cy})`}
                />
              )}

              {/* Core target dot */}
              <circle
                cx={cx}
                cy={cy}
                r={16}
                fill={isMatched ? '#10b981' : fInfo.color}
                stroke="#ffffff"
                strokeWidth={2.5}
                filter="url(#noteGlow)"
              />

              {/* Finger number inside dot */}
              <text
                x={cx}
                y={cy + 5}
                textAnchor="middle"
                fill="#020617"
                fontSize="14"
                fontWeight="900"
              >
                {fInfo.short}
              </text>

              {/* Floating note name pill above target */}
              {showNoteNames && (
                <g transform={`translate(${cx}, ${cy - 26})`}>
                  <rect
                    x={-20}
                    y={-11}
                    width={40}
                    height={18}
                    rx={9}
                    fill="#0f172a"
                    stroke={isMatched ? '#34d399' : fInfo.ring}
                    strokeWidth={1.2}
                  />
                  <text
                    x={0}
                    y={2}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="10.5"
                    fontWeight="700"
                  >
                    {noteLabel}
                  </text>
                </g>
              )}
            </g>
          );
        })()}

        {/* Live detected note marker (when playing a note different from target, or in free play) */}
        {detectedPosition &&
          (!targetStep ||
            detectedPosition.string !== targetStep.string ||
            detectedPosition.fret !== targetStep.fret) && (() => {
            const cx = fretCenterX(detectedPosition.fret);
            const cy = stringY(detectedPosition.string);
            const noteLabel = fretToNoteName(
              detectedPosition.string,
              detectedPosition.fret
            );
            const dotColor = isBuzzing
              ? '#f59e0b'
              : targetStep
                ? '#f43f5e'
                : '#38bdf8';

            return (
              <g className="pointer-events-none">
                <circle
                  cx={cx}
                  cy={cy}
                  r={15}
                  fill={dotColor}
                  fillOpacity={0.92}
                  stroke="#ffffff"
                  strokeWidth={2}
                  filter="url(#noteGlow)"
                />
                <text
                  x={cx}
                  y={cy + 4}
                  textAnchor="middle"
                  fill="#020617"
                  fontSize="11"
                  fontWeight="800"
                >
                  {noteLabel}
                </text>
              </g>
            );
          })()}
      </svg>
    </div>
  );
};
