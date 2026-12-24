import { useEffect, useRef, useState } from 'react';
import type { GuitarStringDef } from './musicTheory';
import type { PitchFrame } from './pitchEngine';
import { EMPTY_TUNER_READING, TunerTracker, type TunerReading } from './tunerStabilizer';

export function useTunerReading(
  frame: PitchFrame,
  strings: GuitarStringDef[],
  lockedString: number | null
): TunerReading {
  const trackerRef = useRef<TunerTracker | null>(null);
  const [reading, setReading] = useState<TunerReading>(EMPTY_TUNER_READING);

  useEffect(() => {
    const tracker = (trackerRef.current ??= new TunerTracker(strings, lockedString));
    tracker.configure(strings, lockedString);
    setReading(tracker.push(frame));
  }, [frame, strings, lockedString]);

  // Показание от предыдущей струны не должно мелькнуть после переключения
  if (lockedString !== null && reading.string?.stringNumber !== lockedString) {
    return {
      ...EMPTY_TUNER_READING,
      string: strings.find((s) => s.stringNumber === lockedString) ?? null,
    };
  }
  return reading;
}

export interface TunerInstruction {
  tone: 'idle' | 'ok' | 'tighten' | 'loosen' | 'other';
  title: string;
  detail: string;
}

export function describeTunerReading(reading: TunerReading, connected = true): TunerInstruction {
  const s = reading.string;
  if (!connected) return { tone: 'idle', title: 'Микрофон выключен', detail: '' };
  if (!s || reading.advice === 'none') {
    return {
      tone: 'idle',
      title: s ? `Дёрните ${s.stringNumber}-ю струну` : 'Дёрните любую струну',
      detail: 'Одну, открытую, и дайте ей позвенеть 2–3 секунды.',
    };
  }
  if (reading.advice === 'wrong-string' && reading.otherString) {
    return {
      tone: 'other',
      title: `Это другая струна, нужна ${s.stringNumber}-я`,
      detail: `Слышу звук ближе к ${reading.otherString.stringNumber}-й (${reading.otherString.name}). Колок пока не крутите.`,
    };
  }
  if (reading.advice === 'ok') {
    return { tone: 'ok', title: 'В строе!', detail: 'Колок больше не трогайте.' };
  }
  const off = Math.abs(reading.displayCents ?? 0);
  const amount =
    off > 100
      ? `Далеко: примерно ${(off / 100).toFixed(1).replace('.', ',')} полутона.`
      : off > 25
        ? 'Примерно четверть оборота колка.'
        : 'Совсем чуть-чуть.';
  return reading.advice === 'tighten'
    ? { tone: 'tighten', title: 'Подтяните струну', detail: `Звучит ниже, чем нужно. ${amount}` }
    : { tone: 'loosen', title: 'Ослабьте струну', detail: `Звучит выше, чем нужно. ${amount}` };
}
