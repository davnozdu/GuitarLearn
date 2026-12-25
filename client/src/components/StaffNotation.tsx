import React from 'react';
import type { NoteStep } from '../../../shared/types';
import {
  FINGER_INFO,
  fretToMidi,
  midiToNoteInfo,
  type TuningOffset,
} from '../audio/musicTheory';
import { useIsPhone } from '../useDevice';

/**
 * Maps pitch class 0..11 to diatonic step (0=C, 1=D, 2=E, 3=F, 4=G, 5=A, 6=B) + sharp flag.
 */
const PC_TO_DIATONIC: { dia: number; sharp: boolean }[] = [
  { dia: 0, sharp: false }, // C
  { dia: 0, sharp: true },  // C#
  { dia: 1, sharp: false }, // D
  { dia: 1, sharp: true },  // D#
  { dia: 2, sharp: false }, // E
  { dia: 3, sharp: false }, // F
  { dia: 3, sharp: true },  // F#
  { dia: 4, sharp: false }, // G
  { dia: 4, sharp: true },  // G#
  { dia: 5, sharp: false }, // A
  { dia: 5, sharp: true },  // A#
  { dia: 6, sharp: false }, // B
];

/**
 * Guitar sheet music uses a transposing treble clef (8vb):
 * notes are written 1 octave higher than they sound (e.g. low E2 is written as E3,
 * 3 ledger lines below the treble staff; open G3 is written on the 2nd line G4).
 *
 * Returns `staffPos` where:
 *   0 = bottom staff line (written E4)
 *   2 = 2nd line (written G4)
 *   4 = middle line (written B4)
 *   6 = 4th line (written D5)
 *   8 = top staff line (written F5)
 */
export function midiToGuitarStaffPos(soundingMidi: number): {
  staffPos: number;
  sharp: boolean;
} {
  const writtenMidi = Math.round(soundingMidi) + 12;
  const pc = ((writtenMidi % 12) + 12) % 12;
  const writtenOctave = Math.floor(writtenMidi / 12) - 1;
  const { dia, sharp } = PC_TO_DIATONIC[pc];
  // E4 has octave 4, dia 2 => 4 * 7 + 2 = 30
  const diatonicFromC0 = writtenOctave * 7 + dia;
  return {
    staffPos: diatonicFromC0 - 30,
    sharp,
  };
}

function getLedgerLinePositions(staffPos: number): number[] {
  const lines: number[] = [];
  if (staffPos <= -2) {
    for (let p = -2; p >= staffPos; p -= 2) {
      lines.push(p);
    }
  } else if (staffPos >= 10) {
    for (let p = 10; p <= staffPos; p += 2) {
      lines.push(p);
    }
  }
  return lines;
}

export interface StaffHighwayProps {
  steps: NoteStep[];
  stepIndex: number;
  active?: boolean;
  isMatched?: boolean;
  semitoneOffset?: TuningOffset;
  hintOpacity?: number;
  hideHints?: boolean;
  onSelectStep?: (idx: number) => void;
}

/**
 * Synchronized scrolling classical treble-clef (8vb) notation highway.
 * Uses the exact same playLineX (165) & stepSpacing (88) as TabHighway so each note
 * aligns vertically right above its guitar fret!
 */
export const StaffHighway: React.FC<StaffHighwayProps> = ({
  steps,
  stepIndex,
  active = false,
  isMatched = false,
  semitoneOffset = 0,
  hintOpacity = 1,
  hideHints = false,
  onSelectStep,
}) => {
  const isPhone = useIsPhone();
  if (steps.length === 0) return null;

  const width = isPhone ? 500 : 1000;
  const height = 112;
  const playLineX = 165;
  const stepSpacing = 88;

  // Vertical geometry: 5 staff lines at pos 0, 2, 4, 6, 8
  const stepPx = 4.6; // half-space height (line spacing = 9.2px)
  const bottomLineY = 66; // pos = 0 (written E4)
  const posToY = (pos: number) => bottomLineY - pos * stepPx;

  const windowStart = Math.max(0, stepIndex - 2);
  const windowEnd = Math.min(steps.length - 1, stepIndex + 10);
  const visibleIndices: number[] = [];
  for (let i = windowStart; i <= windowEnd; i++) visibleIndices.push(i);

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-950/90 px-2 py-1 shadow-inner">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none"
        role="img"
        aria-label="Нотный стан (скрипичный ключ)"
      >
        {/* Subtle Play-Line */}
        <line
          x1={playLineX}
          y1={6}
          x2={playLineX}
          y2={height - 6}
          stroke={isMatched ? '#34d399' : 'rgba(56,189,248,0.45)'}
          strokeWidth={isMatched ? 2.8 : 1.8}
        />

        {/* 5 Staff Lines */}
        {[0, 2, 4, 6, 8].map((pos) => (
          <line
            key={`staff-line-${pos}`}
            x1={22}
            y1={posToY(pos)}
            x2={width - 14}
            y2={posToY(pos)}
            stroke="rgba(148,163,184,0.38)"
            strokeWidth={1.05}
          />
        ))}

        {/* Treble Clef (8vb guitar clef) */}
        <text
          x={38}
          y={bottomLineY - 2}
          fill="#94a3b8"
          fontSize="44"
          fontFamily="serif"
          textAnchor="middle"
        >
          𝄞
        </text>
        <text
          x={38}
          y={bottomLineY + 12}
          fill="#64748b"
          fontSize="9.5"
          fontWeight="800"
          textAnchor="middle"
        >
          8
        </text>
        <text
          x={74}
          y={16}
          fill="#64748b"
          fontSize="9"
          fontWeight="700"
        >
          НОТЫ
        </text>

        {/* Vertical measure lines every 4 notes */}
        {visibleIndices.map((idx) => {
          if (idx === 0 || idx % 4 !== 0) return null;
          const x = playLineX + (idx - stepIndex) * stepSpacing - stepSpacing * 0.5;
          if (x < 72 || x > width - 16) return null;
          return (
            <line
              key={`sbar-${idx}`}
              x1={x}
              y1={posToY(8)}
              x2={x}
              y2={posToY(0)}
              stroke="rgba(148,163,184,0.22)"
              strokeWidth={1}
            />
          );
        })}

        {/* Gliding Musical Notes */}
        {!hideHints ? (
          <g opacity={hintOpacity}>
            {visibleIndices.map((idx) => {
              const step = steps[idx];
              const delta = idx - stepIndex;
              const x = playLineX + delta * stepSpacing;
              const midi = fretToMidi(step.string, step.fret, semitoneOffset);
              const { staffPos, sharp } = midiToGuitarStaffPos(midi);
              const noteInfo = midiToNoteInfo(midi);
              const y = Math.max(14, Math.min(height - 20, posToY(staffPos)));
              const ledgers = getLedgerLinePositions(staffPos);
              const fInfo = FINGER_INFO[step.finger];
              const isCurrent = delta === 0;
              const isPast = delta < 0;
              const noteOpacity = isPast
                ? 0.22
                : isCurrent
                  ? 1
                  : Math.max(0.45, 1 - delta * 0.065);
              const stemUp = staffPos < 4;
              const color = isCurrent
                ? isMatched
                  ? '#34d399'
                  : fInfo.color
                : '#e2e8f0';

              return (
                <g
                  key={`snote-${idx}`}
                  className={onSelectStep ? 'cursor-pointer' : undefined}
                  style={{
                    transform: `translate(${x}px, 0px)`,
                    transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                  opacity={noteOpacity}
                  onClick={() => onSelectStep?.(idx)}
                >
                  {/* Ledger lines */}
                  {ledgers.map((lp) => {
                    const ly = posToY(lp);
                    if (ly < 8 || ly > height - 12) return null;
                    return (
                      <line
                        key={`led-${lp}`}
                        x1={-12}
                        y1={ly}
                        x2={12}
                        y2={ly}
                        stroke={isCurrent ? color : 'rgba(203,213,225,0.55)'}
                        strokeWidth={1.3}
                      />
                    );
                  })}

                  {/* Accidental sharp sign */}
                  {sharp && (
                    <text
                      x={-13}
                      y={y + 4.5}
                      fill={color}
                      fontSize="13"
                      fontWeight="800"
                      textAnchor="middle"
                    >
                      ♯
                    </text>
                  )}

                  {/* Note stem */}
                  <line
                    x1={stemUp ? 5.2 : -5.2}
                    y1={y}
                    x2={stemUp ? 5.2 : -5.2}
                    y2={stemUp ? Math.max(8, y - 24) : Math.min(height - 14, y + 24)}
                    stroke={color}
                    strokeWidth={isCurrent ? 2 : 1.5}
                  />

                  {/* Oval tilted notehead */}
                  <ellipse
                    cx={0}
                    cy={y}
                    rx={6.2}
                    ry={4.4}
                    transform={`rotate(-18 0 ${y})`}
                    fill={color}
                    stroke={isCurrent && active ? '#ffffff' : 'none'}
                    strokeWidth={1.2}
                  />

                  {/* Russian + Latin note caption along bottom for natural memorization */}
                  {delta >= 0 && delta <= 6 && (
                    <text
                      x={0}
                      y={height - 4}
                      textAnchor="middle"
                      fill={isCurrent ? '#6ee7b7' : '#94a3b8'}
                      fontSize={isCurrent ? '10' : '8.5'}
                      fontWeight={isCurrent ? '800' : '600'}
                    >
                      {noteInfo.ruNote} ({noteInfo.note})
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        ) : (
          <text
            x={width / 2 + 40}
            y={height / 2 + 4}
            textAnchor="middle"
            fill="#a855f7"
            fontSize="12"
            fontWeight="700"
            opacity={0.75}
          >
            Нотный стан скрыт в слепом режиме запоминания
          </text>
        )}
      </svg>
    </div>
  );
};

export interface SingleNoteStaffProps {
  /** Sounding MIDI note number to draw on the guitar treble staff */
  midi: number | null;
  /** Optional second live-played MIDI note shown in sky/emerald for comparison */
  playedMidi?: number | null;
  /** Whether to show Russian + Latin name caption below the note */
  showLabel?: boolean;
  /** Highlight state */
  matched?: boolean;
}

/**
 * Large crystal-clear single-note treble-clef staff for the dedicated Note Trainer («Тренажёр нот»).
 */
export const SingleNoteStaff: React.FC<SingleNoteStaffProps> = ({
  midi,
  playedMidi = null,
  showLabel = true,
  matched = false,
}) => {
  const width = 340;
  const height = 168;
  const stepPx = 7.2;
  const bottomLineY = 104; // pos = 0 (E4)
  const posToY = (pos: number) => bottomLineY - pos * stepPx;

  const targetData = midi !== null ? midiToGuitarStaffPos(midi) : null;
  const targetInfo = midi !== null ? midiToNoteInfo(midi) : null;
  const playedData = playedMidi !== null ? midiToGuitarStaffPos(playedMidi) : null;

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-3 flex flex-col items-center justify-center">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full max-w-[330px] h-auto select-none"
        role="img"
        aria-label="Нотный стан с текущей нотой"
      >
        {/* 5 Staff lines */}
        {[0, 2, 4, 6, 8].map((pos) => (
          <line
            key={`sl-${pos}`}
            x1={26}
            y1={posToY(pos)}
            x2={width - 24}
            y2={posToY(pos)}
            stroke="rgba(148,163,184,0.48)"
            strokeWidth={1.4}
          />
        ))}

        {/* Treble Clef (8vb) */}
        <text
          x={58}
          y={bottomLineY - 4}
          fill="#cbd5e1"
          fontSize="66"
          fontFamily="serif"
          textAnchor="middle"
        >
          𝄞
        </text>
        <text
          x={58}
          y={bottomLineY + 17}
          fill="#64748b"
          fontSize="12"
          fontWeight="800"
          textAnchor="middle"
        >
          8
        </text>

        {/* Target Note */}
        {targetData && (() => {
          const cx = 185;
          const y = Math.max(18, Math.min(height - 20, posToY(targetData.staffPos)));
          const ledgers = getLedgerLinePositions(targetData.staffPos);
          const stemUp = targetData.staffPos < 4;
          const color = matched ? '#34d399' : '#f8fafc';

          return (
            <g>
              {ledgers.map((lp) => {
                const ly = posToY(lp);
                if (ly < 10 || ly > height - 10) return null;
                return (
                  <line
                    key={`tl-${lp}`}
                    x1={cx - 19}
                    y1={ly}
                    x2={cx + 19}
                    y2={ly}
                    stroke={color}
                    strokeWidth={1.8}
                  />
                );
              })}

              {targetData.sharp && (
                <text
                  x={cx - 21}
                  y={y + 7}
                  fill={matched ? '#34d399' : '#fbbf24'}
                  fontSize="22"
                  fontWeight="800"
                  textAnchor="middle"
                >
                  ♯
                </text>
              )}

              <line
                x1={stemUp ? cx + 8.5 : cx - 8.5}
                y1={y}
                x2={stemUp ? cx + 8.5 : cx - 8.5}
                y2={stemUp ? Math.max(10, y - 38) : Math.min(height - 10, y + 38)}
                stroke={color}
                strokeWidth={2.4}
              />

              <ellipse
                cx={cx}
                cy={y}
                rx={9.8}
                ry={7}
                transform={`rotate(-18 ${cx} ${y})`}
                fill={color}
              />
            </g>
          );
        })()}

        {/* Optional Ghost Played Note to show user visually how high/low they played */}
        {playedData && playedMidi !== midi && (() => {
          const cx = 258;
          const y = Math.max(18, Math.min(height - 20, posToY(playedData.staffPos)));
          const ledgers = getLedgerLinePositions(playedData.staffPos);
          return (
            <g opacity={0.7}>
              {ledgers.map((lp) => (
                <line
                  key={`pl-${lp}`}
                  x1={cx - 14}
                  y1={posToY(lp)}
                  x2={cx + 14}
                  y2={posToY(lp)}
                  stroke="#38bdf8"
                  strokeWidth={1.4}
                />
              ))}
              {playedData.sharp && (
                <text x={cx - 16} y={y + 5} fill="#38bdf8" fontSize="16" fontWeight="800" textAnchor="middle">
                  ♯
                </text>
              )}
              <ellipse
                cx={cx}
                cy={y}
                rx={7.5}
                ry={5.4}
                transform={`rotate(-18 ${cx} ${y})`}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={2.2}
              />
              <text x={cx} y={height - 6} textAnchor="middle" fill="#38bdf8" fontSize="10" fontWeight="700">
                Ты
              </text>
            </g>
          );
        })()}
      </svg>

      {showLabel && targetInfo && (
        <div className="mt-1 flex items-baseline gap-2">
          <span className={`text-lg font-black ${matched ? 'text-emerald-400' : 'text-white'}`}>
            {targetInfo.ruNote}
          </span>
          <span className="text-sm font-mono font-bold text-sky-300">
            {targetInfo.fullName}
          </span>
        </div>
      )}
    </div>
  );
};
