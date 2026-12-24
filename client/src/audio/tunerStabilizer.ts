import { centsBetweenFrequencies, type GuitarStringDef } from './musicTheory';

export interface TunerInput {
  frequency: number | null;
  clarity: number;
  /** Счётчик ударов по струне: меняется при каждом новом щипке */
  onsetId: number;
  timestamp: number;
}

export type TunerAdvice = 'none' | 'tighten' | 'loosen' | 'ok' | 'wrong-string';

export interface TunerReading {
  string: GuitarStringDef | null;
  /** Сглаженное отклонение для стрелки */
  cents: number | null;
  /** Округлённое отклонение для текста, обновляется ~4 раза в секунду */
  displayCents: number | null;
  frequency: number | null;
  advice: TunerAdvice;
  /** Струна звучит прямо сейчас (false — показано последнее измерение) */
  live: boolean;
  /** 0..1 — сколько уже продержались «в строе» */
  holdProgress: number;
  confirmed: boolean;
  /** В режиме одной струны: какая другая струна на самом деле звучит */
  otherString: GuitarStringDef | null;
}

const WINDOW_MS = 450;
const MIN_SAMPLES = 4;
const MIN_SPAN_MS = 45;
const SMOOTH_TAU_MS = 160;
const SNAP_CENTS = 60;
const HOLD_READING_MS = 1500;
const LIVE_GAP_MS = 220;
const SWITCH_STRING_MS = 280;
const FOLD_MEMORY_MS = 2500;
const DISPLAY_EVERY_MS = 250;
const IN_TUNE_ENTER = 5;
const IN_TUNE_LEAVE = 9;
const CONFIRM_MS = 700;
const MIN_CLARITY = 0.6;
/** Перетянуть струну больше чем на кварту практически нельзя: это другая струна */
const MAX_PLAUSIBLE_SHARP = 500;

export const EMPTY_TUNER_READING: TunerReading = {
  string: null,
  cents: null,
  displayCents: null,
  frequency: null,
  advice: 'none',
  live: false,
  holdProgress: 0,
  confirmed: false,
  otherString: null,
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Превращает «сырой» поток частот (десятки кадров в секунду, с выбросами и скачками
 * на обертоны) в спокойное показание, по которому можно крутить колок.
 */
export class TunerTracker {
  private samples: { t: number; cents: number }[] = [];
  private current: GuitarStringDef | null = null;
  private candidate: { stringNumber: number; since: number } | null = null;
  private smooth: number | null = null;
  private advice: TunerAdvice = 'none';
  private displayCents: number | null = null;
  private displayAt = -Infinity;
  private okMs = 0;
  private lastSoundAt = -Infinity;
  private lastSampleAt = -Infinity;
  private lastDirectAt = -Infinity;
  private lastPushAt: number | null = null;
  private lastOnsetId = 0;
  private foldAllowed = false;
  private last: TunerReading = EMPTY_TUNER_READING;

  constructor(
    private strings: GuitarStringDef[],
    private lockedString: number | null = null
  ) {
    this.reset();
  }

  configure(strings: GuitarStringDef[], lockedString: number | null): void {
    if (strings === this.strings && lockedString === this.lockedString) return;
    this.strings = strings;
    this.lockedString = lockedString;
    this.reset();
  }

  reset(): void {
    this.current =
      this.lockedString === null
        ? null
        : this.strings.find((s) => s.stringNumber === this.lockedString) ?? null;
    this.candidate = null;
    this.clearMeasurement();
    this.last = { ...EMPTY_TUNER_READING, string: this.current };
  }

  push(input: TunerInput): TunerReading {
    const now = input.timestamp;
    if (this.lastPushAt !== null && now <= this.lastPushAt) return this.last;
    const dt = this.lastPushAt === null ? 0 : Math.min(60, now - this.lastPushAt);
    this.lastPushAt = now;

    if (input.onsetId !== this.lastOnsetId) {
      this.lastOnsetId = input.onsetId;
      this.foldAllowed = false;
    }

    if (input.frequency !== null && input.clarity >= MIN_CLARITY) {
      this.lastSoundAt = now;
      this.addSample(this.foldHarmonic(input.frequency, now), now, dt);
    } else if (now - this.lastSoundAt > HOLD_READING_MS) {
      this.reset();
      return this.last;
    }

    return (this.last = this.buildReading(now));
  }

  private clearMeasurement(): void {
    this.samples = [];
    this.smooth = null;
    this.advice = 'none';
    this.displayCents = null;
    this.displayAt = -Infinity;
    this.okMs = 0;
    this.lastSampleAt = -Infinity;
    this.foldAllowed = false;
  }

  /**
   * Пока звучит одна и та же струна, детектор иногда перескакивает на её 2-ю, 3-ю, 4-ю
   * гармонику. Возвращаем такие кадры к основному тону. После нового удара не складываем:
   * иначе B3 или E4 засчитались бы как «точная» E2.
   */
  private foldHarmonic(freq: number, now: number): number {
    if (this.foldAllowed && this.smooth !== null && this.current) {
      const base = this.current.frequency * 2 ** (this.smooth / 1200);
      if (Math.abs(centsBetweenFrequencies(freq, base)) < 100) {
        this.lastDirectAt = now;
        return freq;
      }
      if (now - this.lastDirectAt < FOLD_MEMORY_MS) {
        for (const ratio of [2, 3, 4, 1 / 2, 1 / 3]) {
          if (Math.abs(centsBetweenFrequencies(freq / ratio, base)) < 45) return freq / ratio;
        }
      }
    }
    return freq;
  }

  private nearestString(freq: number): GuitarStringDef {
    return this.strings.reduce((best, s) =>
      Math.abs(centsBetweenFrequencies(freq, s.frequency)) <
      Math.abs(centsBetweenFrequencies(freq, best.frequency))
        ? s
        : best
    );
  }

  private addSample(freq: number, now: number, dt: number): void {
    if (this.lockedString === null) {
      const nearest = this.nearestString(freq);
      const current = this.current;
      const stay =
        current !== null &&
        Math.abs(centsBetweenFrequencies(freq, current.frequency)) <=
          Math.abs(centsBetweenFrequencies(freq, nearest.frequency)) + 60;
      if (stay) {
        this.candidate = null;
      } else {
        if (this.candidate?.stringNumber !== nearest.stringNumber) {
          this.candidate = { stringNumber: nearest.stringNumber, since: now };
        }
        if (current !== null && now - this.candidate.since < SWITCH_STRING_MS) return;
        this.candidate = null;
        this.current = nearest;
        this.clearMeasurement();
      }
    }
    if (!this.current) return;

    this.samples.push({ t: now, cents: centsBetweenFrequencies(freq, this.current.frequency) });
    this.samples = this.samples.filter((s) => now - s.t <= WINDOW_MS);
    this.lastSampleAt = now;
    if (this.samples.length < MIN_SAMPLES || now - this.samples[0].t < MIN_SPAN_MS) return;

    const target = median(this.samples.map((s) => s.cents));
    this.smooth =
      this.smooth === null || Math.abs(target - this.smooth) > SNAP_CENTS
        ? target
        : this.smooth + (target - this.smooth) * (1 - Math.exp(-dt / SMOOTH_TAU_MS));
    if (!this.foldAllowed) {
      this.foldAllowed = true;
      this.lastDirectAt = now;
    }

    this.advice = this.nextAdvice(this.smooth);
    this.okMs = this.advice === 'ok' ? this.okMs + dt : 0;
  }

  private nextAdvice(cents: number): TunerAdvice {
    if (this.findOtherString(cents)) return 'wrong-string';
    if (Math.abs(cents) <= (this.advice === 'ok' ? IN_TUNE_LEAVE : IN_TUNE_ENTER)) return 'ok';
    return cents < 0 ? 'tighten' : 'loosen';
  }

  private findOtherString(cents: number): GuitarStringDef | null {
    if (this.lockedString === null || !this.current || Math.abs(cents) < 150) return null;
    const freq = this.current.frequency * 2 ** (cents / 1200);
    const nearest = this.nearestString(freq);
    if (nearest.stringNumber === this.current.stringNumber) return null;
    const sounding = Math.abs(centsBetweenFrequencies(freq, nearest.frequency)) <= 60;
    return sounding || cents > MAX_PLAUSIBLE_SHARP ? nearest : null;
  }

  private buildReading(now: number): TunerReading {
    if (!this.current || this.smooth === null) {
      return { ...EMPTY_TUNER_READING, string: this.current, live: now - this.lastSoundAt < LIVE_GAP_MS };
    }
    if (now - this.displayAt >= DISPLAY_EVERY_MS) {
      this.displayAt = now;
      this.displayCents = Math.round(this.smooth);
    }
    return {
      string: this.current,
      cents: this.smooth,
      displayCents: this.displayCents,
      frequency: this.current.frequency * 2 ** (this.smooth / 1200),
      advice: this.advice,
      live: now - this.lastSampleAt < LIVE_GAP_MS,
      holdProgress: Math.min(1, this.okMs / CONFIRM_MS),
      confirmed: this.okMs >= CONFIRM_MS,
      otherString: this.findOtherString(this.smooth),
    };
  }
}
