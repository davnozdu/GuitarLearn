import type { GuitarType, RightHandAction, UserSettings } from '../../../shared/types';

export type SynthTimbre = 'nylon' | 'steel' | 'electric';

export interface InstrumentPreset {
  type: GuitarType;
  label: string;
  shortLabel: string;
  description: string;
  fretCount: number;
  synthTimbre: SynthTimbre;
  rightHandMode: 'fingerstyle' | 'pick';
  /** Settings patch automatically applied when user switches guitar type */
  settingsPatch: Partial<UserSettings>;
}

export const INSTRUMENT_PRESETS: Record<GuitarType, InstrumentPreset> = {
  classical: {
    type: 'classical',
    label: 'Классическая (нейлон)',
    shortLabel: 'Классика',
    description:
      'Мягкий чувствительный вход для нейлоновых струн, 12 ладов, тёплый тембр эталона и подсказки пальцев правой руки (p, i, m, a).',
    fretCount: 12,
    synthTimbre: 'nylon',
    rightHandMode: 'fingerstyle',
    settingsPatch: {
      guitarType: 'classical',
      noiseGate: 0.01,
      minClarity: 0.78,
      toleranceCents: 38,
      inputGain: 1.35,
      monitorEnabled: false, // Safety: avoid feedback with microphone
    },
  },
  acoustic: {
    type: 'acoustic',
    label: 'Акустическая (металл)',
    shortLabel: 'Акустика',
    description:
      'Сбалансированный порог для звонких металлических струн, 12 ладов, акцент на открытые аккорды, бой и переборы.',
    fretCount: 12,
    synthTimbre: 'steel',
    rightHandMode: 'pick',
    settingsPatch: {
      guitarType: 'acoustic',
      noiseGate: 0.015,
      minClarity: 0.82,
      toleranceCents: 35,
      inputGain: 1.0,
      monitorEnabled: false,
    },
  },
  electric: {
    type: 'electric',
    label: 'Электрогитара (USB / кабель)',
    shortLabel: 'Электро',
    description:
      'Повышенное усиление DI-сигнала, 15 ладов для соло, пауэр-аккорды, подсказки медиатора (↓ ↑) и встроенный мониторинг в наушники (Clean / Crunch).',
    fretCount: 15,
    synthTimbre: 'electric',
    rightHandMode: 'pick',
    settingsPatch: {
      guitarType: 'electric',
      noiseGate: 0.012,
      minClarity: 0.8,
      toleranceCents: 32,
      inputGain: 1.8,
      ampTone: 'clean',
    },
  },
};

export const RIGHT_HAND_LABELS: Record<RightHandAction, { badge: string; full: string }> = {
  p: { badge: 'p (большой)', full: 'Большой палец (p — басовые 6–4 струны)' },
  i: { badge: 'i (указат.)', full: 'Указательный палец (i — обычно 3-я струна)' },
  m: { badge: 'm (средний)', full: 'Средний палец (m — обычно 2-я струна)' },
  a: { badge: 'a (безымян.)', full: 'Безымянный палец (a — обычно 1-я струна)' },
  down: { badge: '↓ вниз', full: 'Удар медиатором вниз (↓)' },
  up: { badge: '↑ вверх', full: 'Удар медиатором вверх (↑)' },
};

/**
 * Automatically infer right-hand hint when a step doesn't specify one explicitly
 */
export function getRightHandHint(
  guitarType: GuitarType,
  stringNumber: number,
  stepIndex: number,
  explicit?: RightHandAction
): { badge: string; full: string } {
  if (explicit) return RIGHT_HAND_LABELS[explicit];

  if (guitarType === 'classical') {
    if (stringNumber >= 4) return RIGHT_HAND_LABELS.p;
    if (stringNumber === 3) return RIGHT_HAND_LABELS.i;
    if (stringNumber === 2) return RIGHT_HAND_LABELS.m;
    return RIGHT_HAND_LABELS.a;
  }

  // Electric & acoustic: alternate picking ↓ ↑
  return stepIndex % 2 === 0 ? RIGHT_HAND_LABELS.down : RIGHT_HAND_LABELS.up;
}
