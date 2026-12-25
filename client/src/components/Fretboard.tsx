import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { NoteStep } from '../../../shared/types';
import {
  FINGER_INFO,
  STANDARD_STRINGS,
  fretToMidi,
  fretToNoteName,
  midiToNoteInfo,
  type FretPosition,
  type TuningOffset,
} from '../audio/musicTheory';
import { playFretNote } from '../audio/synth';
import type { SynthTimbre } from '../audio/instrumentPresets';

export interface FretboardProps {
  /** Number of visible frets (e.g. 12 for classical/acoustic, 15 for electric) */
  fretCount?: number;
  /** Currently expected note in a lesson */
  targetStep?: NoteStep | null;
  /** Next upcoming notes (e.g. [step+1, step+2]) shown with trajectory arrows */
  upcomingSteps?: NoteStep[];
  /** Backward-compatible single next step preview */
  nextStep?: NoteStep | null;
  /** Live detected note position from microphone/USB */
  detectedPosition?: FretPosition | null;
  /** Live detected note name (e.g. "F#2") */
  detectedNoteName?: string | null;
  /** Live cents deviation relative to target (for micro-tuning hint on fretboard) */
  centsToTarget?: number | null;
  /** Whether the currently detected note matches the target cleanly */
  isMatched?: boolean;
  /** Whether the audio engine detects fret buzz / low clarity */
  isBuzzing?: boolean;
  /** 0..1 progress of holding the target note */
  holdProgress?: number;
  /** 0..1 live RMS volume for string vibration amplitude */
  signalRms?: number;
  /** Counter bumped on every clean hit to trigger celebration ripple & hop */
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
  /** Semitone shift from standard E2–E4 tuning (+5 for Guitalele A2–A4) */
  semitoneOffset?: TuningOffset;
  /** Opacity (0..1) of target & upcoming guide markers for Memory Mode */
  hintOpacity?: number;
  /** Hide target & upcoming guide markers completely (Memory Mode stage 3) */
  hideGuide?: boolean;
  /** Overlay note names across EVERY fret on all 6 strings for visual fretboard memorization */
  showAllNotes?: boolean;
}

const INLAY_FRETS = [3, 5, 7, 9, 12, 15];

export const Fretboard: React.FC<FretboardProps> = ({
  fretCount = 12,
  targetStep = null,
  upcomingSteps,
  nextStep = null,
  detectedPosition = null,
  detectedNoteName = null,
  centsToTarget = null,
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
  semitoneOffset = 0,
  hintOpacity = 1,
  hideGuide = false,
  showAllNotes = false,
}) => {
  const [vibPhase, setVibPhase] = useState(0);
  const [clickedFlash, setClickedFlash] = useState<{
    string: number;
    fret: number;
    until: number;
  } | null>(null);
  const [lastHitCoords, setLastHitCoords] = useState<{
    x: number;
    y: number;
    key: number;
  } | null>(null);

  const prevTargetPosRef = useRef<{ x: number; y: number } | null>(null);

  const activeVibratingString =
    detectedPosition?.string ??
    (clickedFlash && clickedFlash.until > performance.now() ? clickedFlash.string : null);

  useEffect(() => {
    if (!activeVibratingString) return;
    let raf = 0;
    const tick = () => {
      setVibPhase((p) => (p + 0.88) % (Math.PI * 2));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [activeVibratingString]);

  const width = 1000;
  const height = 296;
  const padTop = 52; // extra breathing room for bouncing pointer & floating badges
  const padBottom = 38;
  const boardTop = padTop;
  const boardHeight = height - padTop - padBottom;
  const openColWidth = 66;
  const nutWidth = 10;
  const boardStartX = leftHanded ? 24 : openColWidth + nutWidth;
  const boardWidth = width - openColWidth - nutWidth - 24;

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
    return xs;
  }, [fretCount, boardWidth]);

  const fretLineX = (fretIdx: number): number => {
    const rel = fretBoundaries[fretIdx] ?? 0;
    return leftHanded ? boardStartX + boardWidth - rel : boardStartX + rel;
  };

  const fretCenterX = (fret: number): number => {
    if (fret === 0) {
      return leftHanded
        ? boardStartX + boardWidth + nutWidth + openColWidth / 2
        : openColWidth / 2;
    }
    const clampedFret = Math.min(fretCount, Math.max(1, fret));
    const x1 = fretLineX(clampedFret - 1);
    const x2 = fretLineX(clampedFret);
    return (x1 + x2) / 2;
  };

  const stringY = (stringNumber: number): number => {
    const idx = stringNumber - 1;
    const step = boardHeight / 5;
    return boardTop + idx * step;
  };

  // Capture coordinates of a clean hit so the celebration burst stays on the hit fret while the guide hops to the next!
  useEffect(() => {
    if (hitFlashKey > 0 && prevTargetPosRef.current) {
      setLastHitCoords({
        x: prevTargetPosRef.current.x,
        y: prevTargetPosRef.current.y,
        key: hitFlashKey,
      });
    }
  }, [hitFlashKey]);

  useEffect(() => {
    if (targetStep) {
      prevTargetPosRef.current = {
        x: fretCenterX(targetStep.fret),
        y: stringY(targetStep.string),
      };
    }
  }, [targetStep, leftHanded, fretCount]);

  const handleCellClick = (stringNumber: 1 | 2 | 3 | 4 | 5 | 6, fret: number) => {
    playFretNote(stringNumber, fret, previewVolume, synthTimbre, semitoneOffset);
    setClickedFlash({ string: stringNumber, fret, until: performance.now() + 550 });
    onFretClick?.(stringNumber, fret);
  };

  const nutX = leftHanded ? boardStartX + boardWidth : openColWidth;
  const scaleSet = useMemo(() => new Set(scalePitchClasses), [scalePitchClasses]);

  // Normalize upcoming lookahead list (up to 2 future steps)
  const lookaheadList: NoteStep[] = useMemo(() => {
    if (upcomingSteps && upcomingSteps.length > 0) return upcomingSteps.slice(0, 2);
    if (nextStep) return [nextStep];
    return [];
  }, [upcomingSteps, nextStep]);

  const holdRadius = 22;
  const holdCircumference = 2 * Math.PI * holdRadius;
  const holdOffset = holdCircumference * (1 - Math.max(0, Math.min(1, holdProgress)));

  // Determine whether the currently detected note is a WRONG press relative to target
  const isWrongPress = Boolean(
    targetStep &&
      detectedPosition &&
      !isMatched &&
      (detectedPosition.string !== targetStep.string ||
        detectedPosition.fret !== targetStep.fret)
  );

  // Build curved SVG path between two fretboard points
  const buildArcPath = (x1: number, y1: number, x2: number, y2: number, bend = -26): string => {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2 + bend;
    return `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`;
  };

  // Short directional hint when user plays wrong fret/string
  const correctionHint = useMemo(() => {
    if (!isWrongPress || !targetStep || !detectedPosition) return null;
    if (detectedPosition.string === targetStep.string) {
      const diff = targetStep.fret - detectedPosition.fret;
      const abs = Math.abs(diff);
      const dirArrow = leftHanded
        ? diff > 0
          ? '←'
          : '→'
        : diff > 0
          ? '→'
          : '←';
      const dirWord = diff > 0 ? 'правее' : 'левее';
      return `${dirArrow} ${dirWord} на ${abs} л.`;
    }
    return `Струна ${targetStep.string} ${
      targetStep.fret === 0 ? '(откр.)' : `(лад ${targetStep.fret})`
    }`;
  }, [isWrongPress, targetStep, detectedPosition, leftHanded]);

  // На телефоне гриф шире экрана: держим в кадре лад, который нужно прижать
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const focusX = fretCenterX(targetStep && !hideGuide ? targetStep.fret : 0) / width;
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || box.scrollWidth <= box.clientWidth + 1) return;
    const x = focusX * box.scrollWidth;
    const margin = box.clientWidth * 0.2;
    if (x >= box.scrollLeft + margin && x <= box.scrollLeft + box.clientWidth - margin) return;
    box.scrollTo({ left: x - box.clientWidth / 2, behavior: 'smooth' });
  }, [focusX]);

  return (
    <div
      ref={scrollRef}
      className="w-full overflow-x-auto rounded-2xl border border-slate-800/90 bg-slate-900/75 p-2 sm:p-3 shadow-2xl shadow-black/40"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full min-w-[680px] select-none"
        role="img"
        aria-label="Интерактивный анимированный гриф гитары"
      >
        <defs>
          <linearGradient id="rosewoodGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3c2418" />
            <stop offset="45%" stopColor="#2a170f" />
            <stop offset="100%" stopColor="#1e100a" />
          </linearGradient>

          <pattern id="woodGrain" width="120" height="24" patternUnits="userSpaceOnUse">
            <path
              d="M0 6 Q 35 2, 70 7 T 120 6 M0 18 Q 45 22, 90 16 T 120 18"
              stroke="rgba(255,210,170,0.045)"
              strokeWidth="1.2"
              fill="none"
            />
          </pattern>

          <linearGradient id="fretWire" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#64748b" />
            <stop offset="50%" stopColor="#e2e8f0" />
            <stop offset="100%" stopColor="#475569" />
          </linearGradient>

          <linearGradient id="nutGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#cbd5e1" />
            <stop offset="50%" stopColor="#f8fafc" />
            <stop offset="100%" stopColor="#94a3b8" />
          </linearGradient>

          <filter id="noteGlow" x="-45%" y="-45%" width="190%" height="190%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* Arrowhead markers for next-note trajectory & wrong-to-target correction */}
          <marker
            id="arrowNext"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
          </marker>

          <marker
            id="arrowFix"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#fb7185" />
          </marker>
        </defs>

        {/* Open-string header label */}
        <text
          x={fretCenterX(0)}
          y={28}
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

        {/* Scale overlay dots */}
        {scaleSet.size > 0 &&
          STANDARD_STRINGS.map((str) =>
            Array.from({ length: fretCount + 1 }, (_, fret) => {
              const midi = fretToMidi(str.stringNumber, fret, semitoneOffset);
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

        {/* Guitar Strings with live physical vibration */}
        {STANDARD_STRINGS.map((str) => {
          const y = stringY(str.stringNumber);
          const isVib = activeVibratingString === str.stringNumber;
          const amp = isVib
            ? Math.min(8, Math.max(2.4, signalRms * 58 + 2.4)) * Math.sin(vibPhase)
            : 0;
          const xStart = leftHanded ? boardStartX : openColWidth + nutWidth / 2;
          const xEnd = leftHanded ? boardStartX + boardWidth + nutWidth / 2 : width - 24;
          const xMid = (xStart + xEnd) / 2;

          const strokeColor = isVib
            ? isMatched
              ? '#34d399'
              : isWrongPress
                ? '#fb7185'
                : isBuzzing
                  ? '#fbbf24'
                  : '#7dd3fc'
            : targetStep?.string === str.stringNumber
              ? '#e2e8f0'
              : str.stringNumber >= 4
                ? '#d6b48c'
                : '#cbd5e1';

          return (
            <g key={`string-${str.stringNumber}`}>
              <text
                x={leftHanded ? width - 12 : 12}
                y={y + 4}
                textAnchor="middle"
                fill={targetStep?.string === str.stringNumber ? '#34d399' : '#94a3b8'}
                fontSize="11.5"
                fontWeight="800"
              >
                {str.stringNumber}
              </text>

              <line
                x1={xStart}
                y1={y + 2}
                x2={xEnd}
                y2={y + 2}
                stroke="rgba(0,0,0,0.45)"
                strokeWidth={str.gauge}
              />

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

        {/* Optional Full-Fretboard Note Map Overlay (for visual memorization of all notes on every fret) */}
        {showAllNotes &&
          STANDARD_STRINGS.map((str) =>
            Array.from({ length: fretCount + 1 }, (_, fret) => {
              // Skip if target or extra marker already sits right on this fret
              if (
                !hideGuide &&
                targetStep &&
                targetStep.string === str.stringNumber &&
                targetStep.fret === fret
              ) {
                return null;
              }
              if (
                extraMarkers.some(
                  (m) => m.string === str.stringNumber && m.fret === fret
                )
              ) {
                return null;
              }
              const midi = fretToMidi(str.stringNumber, fret, semitoneOffset);
              const info = midiToNoteInfo(midi);
              const isSharp = info.note.includes('#');
              const cx = fretCenterX(fret);
              const cy = stringY(str.stringNumber);

              return (
                <g
                  key={`allnote-${str.stringNumber}-${fret}`}
                  className="pointer-events-none"
                  opacity={isSharp ? 0.52 : 0.88}
                >
                  <rect
                    x={cx - (isSharp ? 11 : 10)}
                    y={cy - 8.5}
                    width={isSharp ? 22 : 20}
                    height={17}
                    rx={8.5}
                    fill={isSharp ? '#0f172a' : '#1e293b'}
                    stroke={isSharp ? '#334155' : '#475569'}
                    strokeWidth={1}
                  />
                  <text
                    x={cx}
                    y={cy + 3.5}
                    textAnchor="middle"
                    fill={isSharp ? '#94a3b8' : '#e2e8f0'}
                    fontSize={isSharp ? '8.5' : '9.5'}
                    fontWeight={isSharp ? '600' : '800'}
                  >
                    {info.note}
                  </text>
                </g>
              );
            })
          )}

        {/* Clickable hit zones */}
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
                  Струна {str.stringNumber}, лад {fret} ({fretToNoteName(str.stringNumber, fret, semitoneOffset)}) — нажмите, чтобы послушать
                </title>
              </rect>
            );
          })
        )}

        {/* Extra static markers (chords / song editor) */}
        {extraMarkers.map((m, idx) => {
          const cx = fretCenterX(m.fret);
          const cy = stringY(m.string);
          const fInfo = FINGER_INFO[m.finger];
          return (
            <g key={`extra-${idx}`} className="pointer-events-none" opacity={0.88}>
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

        {/* Animated trajectory arrows from Current Target -> Next (+1) -> Next (+2) */}
        {!hideGuide && targetStep && lookaheadList.length > 0 && (() => {
          const x0 = fretCenterX(targetStep.fret);
          const y0 = stringY(targetStep.string);
          const step1 = lookaheadList[0];
          const x1 = fretCenterX(step1.fret);
          const y1 = stringY(step1.string);
          const sameAsTarget = step1.string === targetStep.string && step1.fret === targetStep.fret;

          const step2 = lookaheadList[1];
          const x2 = step2 ? fretCenterX(step2.fret) : 0;
          const y2 = step2 ? stringY(step2.string) : 0;
          const same2As1 = step2 && step2.string === step1.string && step2.fret === step1.fret;

          return (
            <g className="pointer-events-none" opacity={hintOpacity}>
              {!sameAsTarget && (
                <path
                  d={buildArcPath(x0, y0, x1, y1, y1 >= y0 ? -24 : 24)}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={2.4}
                  strokeDasharray="6 6"
                  opacity={0.78}
                  markerEnd="url(#arrowNext)"
                  className="fret-flow-dash"
                />
              )}
              {step2 && !same2As1 && (
                <path
                  d={buildArcPath(x1, y1, x2, y2, y2 >= y1 ? -18 : 18)}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={1.6}
                  strokeDasharray="4 6"
                  opacity={0.35}
                />
              )}
            </g>
          );
        })()}

        {/* Lookahead upcoming notes (+1 "Далее" and +2 "Потом") */}
        {!hideGuide && lookaheadList.map((upStep, idx) => {
          if (
            targetStep &&
            upStep.string === targetStep.string &&
            upStep.fret === targetStep.fret
          ) {
            return null;
          }
          // Avoid overlapping +2 right on top of +1
          if (
            idx === 1 &&
            lookaheadList[0].string === upStep.string &&
            lookaheadList[0].fret === upStep.fret
          ) {
            return null;
          }

          const cx = fretCenterX(upStep.fret);
          const cy = stringY(upStep.string);
          const fInfo = FINGER_INFO[upStep.finger];
          const isImmediateNext = idx === 0;

          return (
            <g
              key={`upcoming-${idx}`}
              className="pointer-events-none"
              opacity={(isImmediateNext ? 0.85 : 0.48) * hintOpacity}
            >
              <circle
                cx={cx}
                cy={cy}
                r={isImmediateNext ? 14 : 11}
                fill="#0f172a"
                stroke={fInfo.color}
                strokeWidth={isImmediateNext ? 2.4 : 1.6}
                strokeDasharray={isImmediateNext ? '5 3' : '3 3'}
              />
              <text
                x={cx}
                y={cy + 4}
                textAnchor="middle"
                fill={fInfo.ring}
                fontSize={isImmediateNext ? '12' : '10'}
                fontWeight="800"
              >
                {fInfo.short}
              </text>
              {isImmediateNext && (
                <g transform={`translate(${cx}, ${cy + 23})`}>
                  <rect
                    x={-22}
                    y={-8}
                    width={44}
                    height={14}
                    rx={7}
                    fill="#082f49"
                    stroke="#38bdf8"
                    strokeWidth={1}
                  />
                  <text
                    x={0}
                    y={2}
                    textAnchor="middle"
                    fill="#7dd3fc"
                    fontSize="8.5"
                    fontWeight="800"
                  >
                    ДАЛЕЕ
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Celebration burst & floating "✓" at the fret that was just cleanly hit */}
        {lastHitCoords && (
          <g
            key={`hit-fx-${lastHitCoords.key}`}
            transform={`translate(${lastHitCoords.x}, ${lastHitCoords.y})`}
            className="pointer-events-none"
          >
            <circle
              cx={0}
              cy={0}
              r={18}
              fill="none"
              stroke="#34d399"
              strokeWidth={4}
              className="fret-hit-burst"
            />
            <text
              x={0}
              y={-14}
              textAnchor="middle"
              fill="#34d399"
              fontSize="16"
              fontWeight="900"
              className="fret-float-hit"
            >
              ✓ Чисто!
            </text>
          </g>
        )}

        {/* Smoothly gliding + bouncing Target Guide */}
        {!hideGuide && targetStep && (() => {
          const cx = fretCenterX(targetStep.fret);
          const cy = stringY(targetStep.string);
          const fInfo = FINGER_INFO[targetStep.finger];
          const noteLabel = fretToNoteName(targetStep.string, targetStep.fret, semitoneOffset);

          // Live micro-status pill right on target fret (buzz / sharp / flat / spot-on)
          let microStatus: { text: string; bg: string; fg: string } | null = null;
          if (isMatched) {
            microStatus = { text: '✓ Точно!', bg: '#064e3b', fg: '#6ee7b7' };
          } else if (isBuzzing) {
            microStatus = { text: 'Дребезг — прижми!', bg: '#78350f', fg: '#fde68a' };
          } else if (
            centsToTarget !== null &&
            detectedPosition &&
            detectedPosition.string === targetStep.string &&
            detectedPosition.fret === targetStep.fret &&
            Math.abs(centsToTarget) > 16
          ) {
            microStatus =
              centsToTarget > 0
                ? { text: 'Чуть выше ↓', bg: '#78350f', fg: '#fde68a' }
                : { text: 'Чуть ниже ↑', bg: '#78350f', fg: '#fde68a' };
          }

          return (
            <g
              className="pointer-events-none fret-smooth-move"
              style={{ transform: `translate(${cx}px, ${cy}px)` }}
              opacity={isMatched ? 1 : hintOpacity}
            >
              {/* Bouncing pointer arrow hovering above the target fret */}
              <g className="fret-bounce-pointer" transform="translate(0, -34)">
                <path
                  d="M -7 -8 L 7 -8 L 0 2 Z"
                  fill={isMatched ? '#34d399' : '#f8fafc'}
                  filter="url(#noteGlow)"
                />
              </g>

              {/* Pulsing guide ring */}
              <circle
                cx={0}
                cy={0}
                r={19}
                fill="none"
                stroke={isMatched ? '#34d399' : fInfo.color}
                strokeWidth={2.6}
                className="fret-pulse-ring"
              />

              {/* Hold-progress radial ring */}
              {holdProgress > 0.02 && (
                <circle
                  cx={0}
                  cy={0}
                  r={holdRadius}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth={4.2}
                  strokeLinecap="round"
                  strokeDasharray={holdCircumference}
                  strokeDashoffset={holdOffset}
                  transform="rotate(-90)"
                />
              )}

              {/* Core target dot */}
              <circle
                cx={0}
                cy={0}
                r={16.5}
                fill={isMatched ? '#10b981' : fInfo.color}
                stroke="#ffffff"
                strokeWidth={2.6}
                filter="url(#noteGlow)"
              />

              {/* Finger number inside dot */}
              <text
                x={0}
                y={5}
                textAnchor="middle"
                fill="#020617"
                fontSize="14.5"
                fontWeight="900"
              >
                {fInfo.short}
              </text>

              {/* Floating note name or live micro-status */}
              {microStatus ? (
                <g transform="translate(0, 27)">
                  <rect
                    x={-48}
                    y={-9}
                    width={96}
                    height={17}
                    rx={8.5}
                    fill={microStatus.bg}
                    stroke={microStatus.fg}
                    strokeWidth={1.1}
                  />
                  <text
                    x={0}
                    y={3}
                    textAnchor="middle"
                    fill={microStatus.fg}
                    fontSize="9.5"
                    fontWeight="800"
                  >
                    {microStatus.text}
                  </text>
                </g>
              ) : (
                showNoteNames && (
                  <g transform="translate(0, -24)">
                    <rect
                      x={-20}
                      y={-10}
                      width={40}
                      height={16}
                      rx={8}
                      fill="#0f172a"
                      stroke={fInfo.ring}
                      strokeWidth={1.2}
                    />
                    <text
                      x={0}
                      y={1.5}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="10"
                      fontWeight="800"
                    >
                      {noteLabel}
                    </text>
                  </g>
                )
              )}
            </g>
          );
        })()}

        {/* Live "WHERE YOU PRESSED" Marker + Correction Arrow pointing to Target! */}
        {detectedPosition &&
          (!targetStep ||
            detectedPosition.string !== targetStep.string ||
            detectedPosition.fret !== targetStep.fret) && (() => {
            const dx = fretCenterX(detectedPosition.fret);
            const dy = stringY(detectedPosition.string);
            const noteLabel =
              detectedNoteName ||
              fretToNoteName(detectedPosition.string, detectedPosition.fret, semitoneOffset);

            const dotColor = isWrongPress
              ? '#f43f5e'
              : isBuzzing
                ? '#f59e0b'
                : '#38bdf8';

            const tx = targetStep ? fretCenterX(targetStep.fret) : 0;
            const ty = targetStep ? stringY(targetStep.string) : 0;

            return (
              <g className="pointer-events-none">
                {/* Animated correction arrow from wrong played fret -> target fret */}
                {isWrongPress && targetStep && (
                  <path
                    d={buildArcPath(dx, dy, tx, ty, dy <= ty ? -28 : 28)}
                    fill="none"
                    stroke="#fb7185"
                    strokeWidth={2.8}
                    strokeDasharray="6 5"
                    markerEnd="url(#arrowFix)"
                    className="fret-flow-dash"
                  />
                )}

                {/* Pulsing "YOU PRESSED" marker */}
                <g transform={`translate(${dx}, ${dy})`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={16}
                    fill={dotColor}
                    fillOpacity={0.95}
                    stroke="#ffffff"
                    strokeWidth={2.2}
                    filter="url(#noteGlow)"
                    className={isWrongPress ? 'fret-wrong-pulse' : undefined}
                  />
                  <text
                    x={0}
                    y={4}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="11"
                    fontWeight="900"
                  >
                    {isWrongPress ? '✕' : noteLabel}
                  </text>

                  {/* Explicit caption showing what you pressed + where to move */}
                  <g transform="translate(0, -24)">
                    <rect
                      x={isWrongPress ? -52 : -34}
                      y={-10}
                      width={isWrongPress ? 104 : 68}
                      height={17}
                      rx={8.5}
                      fill={isWrongPress ? '#4c0519' : '#082f49'}
                      stroke={dotColor}
                      strokeWidth={1.1}
                    />
                    <text
                      x={0}
                      y={2}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="9"
                      fontWeight="800"
                    >
                      {isWrongPress
                        ? `Ты: ${noteLabel} • ${correctionHint ?? 'мимо'}`
                        : `Звучит: ${noteLabel}`}
                    </text>
                  </g>
                </g>
              </g>
            );
          })()}
      </svg>
    </div>
  );
};
