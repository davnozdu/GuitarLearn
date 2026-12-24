import type { NoteStep } from '../../../shared/types';
import { fretToNoteName, type TuningOffset } from './musicTheory';

export function isVoiceSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopVoiceCoach(): void {
  if (isVoiceSupported()) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Speaks a concise Russian instruction telling the player exactly where to press next
 */
export function speakStepInstruction(step: NoteStep): void {
  if (!isVoiceSupported()) return;
  try {
    window.speechSynthesis.cancel();
    const text =
      step.fret === 0
        ? `${step.string}-я открытая`
        : `${step.string}-я струна, ${step.fret}-й лад, ${step.finger}-й палец`;

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ru-RU';
    utter.rate = 1.12;
    utter.pitch = 1.0;
    utter.volume = 0.85;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech errors on restricted devices
  }
}

export function describeStepShort(step: NoteStep, tuning: TuningOffset = 0): string {
  const note = fretToNoteName(step.string, step.fret, tuning);
  return step.fret === 0
    ? `${step.string}-я откр. (${note})`
    : `Стр. ${step.string} • Лад ${step.fret} (${note})`;
}
