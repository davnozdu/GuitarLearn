import React from 'react';
import type { GuitarChordDef } from '../audio/chordEngine';
import { FINGER_INFO } from '../audio/musicTheory';

export interface ChordBoxProps {
  chord: GuitarChordDef & { shapeName?: string };
  leftHanded?: boolean;
  /** Optional currently highlighted string (e.g. in arpeggio check mode) */
  highlightString?: number | null;
}

/**
 * Classic vertical songbook chord diagram (6 vertical strings, 4-5 frets, X/O above nut, colored finger dots).
 */
export const ChordBox: React.FC<ChordBoxProps> = ({
  chord,
  leftHanded = false,
  highlightString = null,
}) => {
  const frettedValues = chord.fingering
    .map((f) => f.fret)
    .filter((f) => f > 0);
  const maxFret = frettedValues.length > 0 ? Math.max(...frettedValues) : 3;
  const minFret = frettedValues.length > 0 ? Math.min(...frettedValues) : 1;

  // Show nut at top if chord fits in frets 1..4; otherwise shift diagram to minFret
  const baseFret = maxFret <= 4 ? 1 : minFret;
  const numFrets = 4;

  const width = 176;
  const height = 204;
  const gridLeft = 36;
  const gridRight = 148;
  const gridTop = 44;
  const gridBottom = 172;
  const gridW = gridRight - gridLeft;
  const gridH = gridBottom - gridTop;

  // Standard diagram puts 6th string on left, 1st string on right (mirrored for left-handed)
  const stringX = (stringNumber: number) => {
    const idxFromLeft = leftHanded ? stringNumber - 1 : 6 - stringNumber;
    return gridLeft + (idxFromLeft / 5) * gridW;
  };

  const fretY = (row: number) => gridTop + (row / numFrets) * gridH;

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-3 flex flex-col items-center justify-center shrink-0">
      <div className="text-center mb-1">
        <div className="text-lg font-black text-white leading-tight">
          {chord.name}
        </div>
        {chord.shapeName && chord.shapeName !== chord.name && (
          <div className="text-[10px] font-semibold text-cyan-300">
            форма {chord.shapeName}
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-36 sm:w-40 h-auto select-none"
        role="img"
        aria-label={`Схема аккорда ${chord.name}`}
      >
        {/* Top Nut (when baseFret === 1) or fret position label */}
        {baseFret === 1 ? (
          <rect
            x={gridLeft - 2}
            y={gridTop - 5}
            width={gridW + 4}
            height={6}
            rx={2}
            fill="#f8fafc"
          />
        ) : (
          <text
            x={gridLeft - 12}
            y={fretY(0.5) + 4}
            textAnchor="end"
            fill="#fbbf24"
            fontSize="12"
            fontWeight="900"
          >
            {baseFret}л
          </text>
        )}

        {/* Horizontal fret wires */}
        {Array.from({ length: numFrets + 1 }, (_, i) => (
          <line
            key={`cf-${i}`}
            x1={gridLeft}
            y1={fretY(i)}
            x2={gridRight}
            y2={fretY(i)}
            stroke={i === 0 ? '#cbd5e1' : '#475569'}
            strokeWidth={i === 0 ? 2 : 1.4}
          />
        ))}

        {/* Vertical 6 strings */}
        {[6, 5, 4, 3, 2, 1].map((s) => {
          const x = stringX(s);
          const isHi = highlightString === s;
          return (
            <g key={`cs-${s}`}>
              <line
                x1={x}
                y1={gridTop}
                x2={x}
                y2={gridBottom}
                stroke={isHi ? '#34d399' : s >= 4 ? '#cbd5e1' : '#94a3b8'}
                strokeWidth={isHi ? 2.6 : 1 + (s - 1) * 0.28}
              />
              <text
                x={x}
                y={gridBottom + 17}
                textAnchor="middle"
                fill={isHi ? '#34d399' : '#64748b'}
                fontSize="10.5"
                fontWeight="700"
              >
                {s}
              </text>
            </g>
          );
        })}

        {/* Muted (X), Open (O), and Pressed Finger Dots */}
        {chord.fingering.map((f) => {
          const x = stringX(f.string);

          if (f.fret === -1) {
            return (
              <text
                key={`dot-${f.string}`}
                x={x}
                y={gridTop - 13}
                textAnchor="middle"
                fill="#fb7185"
                fontSize="14"
                fontWeight="900"
              >
                ✕
              </text>
            );
          }

          if (f.fret === 0) {
            return (
              <circle
                key={`dot-${f.string}`}
                cx={x}
                cy={gridTop - 18}
                r={5.5}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={2}
              />
            );
          }

          const relFret = f.fret - baseFret + 1;
          if (relFret < 1 || relFret > numFrets) return null;
          const cy = fretY(relFret - 0.5);
          const fInfo = FINGER_INFO[f.finger];

          return (
            <g key={`dot-${f.string}`}>
              <circle
                cx={x}
                cy={cy}
                r={10.5}
                fill={fInfo.color}
                stroke="#ffffff"
                strokeWidth={1.8}
              />
              <text
                x={x}
                y={cy + 3.8}
                textAnchor="middle"
                fill="#020617"
                fontSize="11"
                fontWeight="900"
              >
                {f.finger > 0 ? f.finger : ''}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
