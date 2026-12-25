import { centsBetweenFrequencies, midiToFrequency } from './musicTheory';
import type { PitchFrame } from './pitchEngine';

const OVERTONE_MS = 300;
const STRING_RING_MS = 5000;
/** Дольше, чем нужно движку, чтобы узнать новую ноту поверх звенящих струн */
const WRONG_HOLD_MS = 280;
const MISS_EVERY_MS = 700;

/**
 * После засчитанной ноты струна ещё звенит. Пока не было нового щипка, этот звук не должен
 * ни считаться ошибкой на следующей ноте, ни засчитывать её, если следующая нота такая же.
 */
export class NoteGate {
  private ringing: { midi: number; onsetId: number } | null = null;
  private overtoneSince: number | null = null;
  private lastHitOnsetId = -1;
  private hitAt = new Map<number, number>();

  /** Вызвать, когда нота засчитана. midi — её высота. */
  hit(midi: number, onsetId: number, now = 0): void {
    this.hitAt.set(midi, now);
    this.ringing = { midi, onsetId };
    this.lastHitOnsetId = onsetId;
    this.overtoneSince = null;
  }

  reset(): void {
    this.ringing = null;
    this.lastHitOnsetId = -1;
    this.hitAt.clear();
  }

  /** Легато играют без щипка. Но если эту ноту брали недавно, скорее всего это звенит та же струна */
  allowsLegato(midi: number, now: number): boolean {
    const last = this.hitAt.get(midi);
    return last === undefined || now - last > STRING_RING_MS;
  }

  /** С последнего попадания не было щипка: всё, что слышно, — эхо прошлых струн, а не ошибка */
  isEcho(frame: { onsetId: number }): boolean {
    return frame.onsetId === this.lastHitOnsetId;
  }

  /** true — в кадре всё ещё звенит предыдущая нота, кадр нужно пропустить */
  isRinging(frame: {
    active: boolean;
    midi: number | null;
    onsetId: number;
    timestamp: number;
  }): boolean {
    if (!this.ringing) return false;
    if (!frame.active || frame.onsetId !== this.ringing.onsetId) {
      this.ringing = null;
      return false;
    }
    if (frame.midi === null) return true;
    const diff = Math.abs(frame.midi - this.ringing.midi);
    // 12, 19, 24 — обертоны той же затухающей струны
    if (diff === 0) {
      this.overtoneSince = null;
      return true;
    }
    if (diff === 12 || diff === 19 || diff === 24) {
      this.overtoneSince ??= frame.timestamp;
      // Обертон мелькает недолго; если держится, это тихо сыгранная новая нота
      if (frame.timestamp - this.overtoneSince < OVERTONE_MS) return true;
    }
    // Другая высота без щипка — легато: это уже новая нота
    this.ringing = null;
    return false;
  }
}

/** Ошибка — это чужая нота, которая держится, а не пара кадров шума в момент щипка. */
export class MissDetector {
  private wrongSince: number | null = null;
  private lastMissAt = -Infinity;

  push(wrong: boolean, now: number): boolean {
    if (!wrong) {
      this.wrongSince = null;
      return false;
    }
    this.wrongSince ??= now;
    if (now - this.wrongSince < WRONG_HOLD_MS || now - this.lastMissAt < MISS_EVERY_MS) return false;
    this.lastMissAt = now;
    return true;
  }

  reset(): void {
    this.wrongSince = null;
    this.lastMissAt = -Infinity;
  }
}

/**
 * Звучит ли нужная нота: либо чисто слышна её высота, либо её только что щипнули поверх
 * других звенящих струн (тогда детектор высоты слышит смесь).
 */
export function hearsNote(
  frame: Pick<PitchFrame, 'frequency' | 'clarity' | 'struckMidi'>,
  targetMidi: number,
  toleranceCents: number,
  minClarity: number
): boolean {
  if (frame.struckMidi === targetMidi) return true;
  return (
    frame.frequency !== null &&
    frame.clarity >= minClarity &&
    Math.abs(Math.round(centsBetweenFrequencies(frame.frequency, midiToFrequency(targetMidi)))) <=
      toleranceCents
  );
}

const MAX_RECOGNITION_MS = 350;

/**
 * На сколько мс нота разошлась с ближайшей долей (минус — раньше). Считаем от щипка: узнавание
 * ноты занимает до 0,2 с, и это задержка тренажёра, а не ученика. heardAt — запас для легато.
 */
export function beatOffsetMs(
  onsetAt: number,
  heardAt: number,
  lastBeatAt: number,
  beatMs: number
): number {
  const sinceOnset = heardAt - onsetAt;
  const playedAt = sinceOnset >= 0 && sinceOnset <= MAX_RECOGNITION_MS ? onsetAt : heardAt;
  const since = playedAt - lastBeatAt;
  return since - beatMs * Math.round(since / beatMs);
}

/** Тот же кадр, но без слышимой ноты: для подсказок, пока звучит эхо */
export function silenceFrame(frame: PitchFrame): PitchFrame {
  return { ...frame, active: false, frequency: null, midi: null, noteName: null, buzzing: false };
}
