import React from 'react';
import { FINGER_INFO } from '../audio/musicTheory';

export interface LeftHandGuideProps {
  /** Currently required left-hand finger: 0 = open string, 1..4 = index..pinky */
  activeFinger: 0 | 1 | 2 | 3 | 4;
  /** Optional next upcoming finger to lightly outline */
  nextFinger?: 0 | 1 | 2 | 3 | 4 | null;
  /** Mirror hand for left-handed guitarists */
  leftHanded?: boolean;
  /** Optional compact styling for Zen mode */
  compact?: boolean;
}

const FINGERS: {
  num: 1 | 2 | 3 | 4;
  x: number;
  topY: number;
  h: number;
  label: string;
}[] = [
  { num: 1, x: 30, topY: 16, h: 48, label: 'Указ.' },
  { num: 2, x: 52, topY: 9, h: 55, label: 'Средн.' },
  { num: 3, x: 74, topY: 14, h: 50, label: 'Безым.' },
  { num: 4, x: 95, topY: 27, h: 37, label: 'Мизин.' },
];

export const LeftHandGuide: React.FC<LeftHandGuideProps> = ({
  activeFinger,
  nextFinger = null,
  leftHanded = false,
  compact = false,
}) => {
  const activeInfo = FINGER_INFO[activeFinger];

  return (
    <div
      className={`rounded-2xl border border-slate-800/90 bg-slate-900/75 flex items-center gap-3 ${
        compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
      }`}
    >
      <svg
        viewBox="0 0 124 106"
        className={`${compact ? 'w-14 h-12' : 'w-16 h-14'} shrink-0 select-none`}
        style={leftHanded ? { transform: 'scaleX(-1)' } : undefined}
        role="img"
        aria-label={`Подсказка пальца левой руки: ${activeInfo.name}`}
      >
        {/* Palm silhouette */}
        <path
          d="M 22 60 L 103 60 Q 108 60 108 68 L 104 90 Q 100 100 62 100 Q 24 100 20 88 L 17 70 Q 16 60 22 60 Z"
          fill="#1e293b"
          stroke="#334155"
          strokeWidth={1.8}
        />

        {/* Thumb behind neck */}
        <path
          d="M 18 76 Q 6 68 8 56 Q 10 47 19 52 L 23 64 Z"
          fill="#1e293b"
          stroke="#334155"
          strokeWidth={1.6}
        />

        {/* 4 Fretting Fingers */}
        {FINGERS.map((f) => {
          const isActive = activeFinger === f.num;
          const isNext = !isActive && nextFinger === f.num;
          const color = FINGER_INFO[f.num].color;
          return (
            <g key={f.num}>
              {isActive && (
                <rect
                  x={f.x - 10}
                  y={f.topY - 3}
                  width={20}
                  height={f.h + 6}
                  rx={10}
                  fill={color}
                  opacity={0.25}
                />
              )}
              <rect
                x={f.x - 7.5}
                y={f.topY}
                width={15}
                height={f.h}
                rx={7.5}
                fill={isActive ? color : '#1e293b'}
                stroke={isActive ? '#ffffff' : isNext ? '#38bdf8' : '#475569'}
                strokeWidth={isActive ? 2 : isNext ? 1.8 : 1.3}
                strokeDasharray={isNext ? '3 2' : undefined}
              />
              {/* Finger number */}
              <text
                x={f.x}
                y={f.topY + 15}
                textAnchor="middle"
                fill={isActive ? '#020617' : isNext ? '#7dd3fc' : '#94a3b8'}
                fontSize="11"
                fontWeight="900"
                style={
                  leftHanded
                    ? {
                        transform: `scaleX(-1)`,
                        transformBox: 'fill-box',
                        transformOrigin: 'center',
                      }
                    : undefined
                }
              >
                {f.num}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="min-w-0">
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
          {leftHanded ? 'Правая (гриф)' : 'Левая рука'}
        </div>
        <div className="flex items-center gap-1.5 mt-0.5">
          <span
            className="inline-flex h-5 w-5 items-center justify-center rounded-md text-xs font-black text-slate-950 shrink-0"
            style={{ backgroundColor: activeInfo.color }}
          >
            {activeInfo.short}
          </span>
          <span className="text-xs font-bold text-white truncate">
            {activeFinger === 0 ? 'Открытая струна' : activeInfo.name}
          </span>
        </div>
        {nextFinger !== null && nextFinger !== undefined && nextFinger !== activeFinger && (
          <div className="text-[10px] text-sky-300 mt-0.5 truncate">
            Далее: {nextFinger === 0 ? 'открытая' : `палец ${nextFinger} (${FINGER_INFO[nextFinger].name.toLowerCase()})`}
          </div>
        )}
      </div>
    </div>
  );
};
