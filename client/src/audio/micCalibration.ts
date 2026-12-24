import type { UserSettings } from '../../../shared/types';

export type MicTuning = Pick<UserSettings, 'inputGain' | 'noiseGate' | 'minClarity'>;

/**
 * Настройки движка на время калибровки: вход открыт широко, чтобы услышать и тихий микрофон
 * телефона. Уровни в кадрах (rawRms, rawPeak) от усиления не зависят.
 */
export const CALIBRATION_LISTEN: MicTuning = { inputGain: 4, noiseGate: 0.003, minClarity: 0.7 };

export interface CalibrationSample {
  timestamp: number;
  rawRms: number;
  rawPeak: number;
  midi: number | null;
  clarity: number;
}

export interface CalibrationString {
  stringNumber: number;
  midi: number;
}

interface StringMeasure {
  stringNumber: number;
  attack: number;
  sustain: number;
  clarity: number;
}

export type CalibrationQuality = 'great' | 'good' | 'poor';

export interface CalibrationResult {
  tuning: MicTuning;
  quality: CalibrationQuality;
  /** Насколько гитара громче комнаты, дБ */
  snrDb: number;
  /** Микрофон перегружается на громком ударе */
  clipping: boolean;
  /** Струны, которые микрофон не расслышал */
  weakStrings: number[];
}

export type CalibrationPhase = 'quiet' | 'strings' | 'strum' | 'done' | 'failed';

export interface CalibrationState {
  phase: CalibrationPhase;
  /** 0..1 внутри текущего шага */
  progress: number;
  target: CalibrationString | null;
  finishedStrings: number[];
  skippedStrings: number[];
  hint: 'none' | 'too-loud' | 'other-string';
  result: CalibrationResult | null;
}

const SETTLE_MS = 400;
const QUIET_MS = 3000;
const MAX_QUIET_RETRIES = 2;
const STRING_MS = 900;
const MIN_MATCHED_FRAMES = 4;
const WRONG_NOTE_FRAMES = 8;
const STRUM_MS = 700;
const CLIP_LEVEL = 0.985;
const TARGET_ATTACK = 0.12;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

/** Гитара ещё может быть расстроена, а телефон — не слышать основной тон 6-й струны (слышна октава) */
function matchesString(midi: number, target: number): boolean {
  return Math.abs(midi - target) <= 2 || Math.abs(midi - target - 12) <= 1;
}

export function computeMicTuning(
  noise: number,
  strings: StringMeasure[],
  strumPeak: number,
  weakStrings: number[]
): CalibrationResult {
  const attack = quantile(strings.map((s) => s.attack), 0.5);
  const quietest = Math.min(...strings.map((s) => s.sustain));
  const room = Math.max(noise, 1e-5);

  const inputGain = Math.round(clamp(TARGET_ATTACK / attack, 0.5, 4) * 10) / 10;
  // Порог выше шума комнаты, но заведомо ниже самой тихой затухающей струны
  const gate = Math.min(Math.max(room * 1.6, Math.min(quietest * 0.4, room * 4)), quietest * 0.7);
  const clarity = quantile(strings.map((s) => s.clarity), 0.2);

  const snrDb = Math.round(20 * Math.log10(attack / room));
  const clipping = strumPeak >= CLIP_LEVEL;
  const quality: CalibrationQuality =
    snrDb < 14 || weakStrings.length >= 2 || room * 1.6 > quietest * 0.7
      ? 'poor'
      : snrDb < 24 || weakStrings.length > 0 || clipping
        ? 'good'
        : 'great';

  return {
    tuning: {
      inputGain,
      noiseGate: Math.round(clamp(gate * inputGain, 0.001, 0.06) * 10000) / 10000,
      minClarity: Math.round(clamp(clarity - 0.12, 0.7, 0.8) * 100) / 100,
    },
    quality,
    snrDb,
    clipping,
    weakStrings,
  };
}

/** Пошаговая калибровка: тишина → шесть открытых струн → громкий удар по всем струнам. */
export class MicCalibration {
  private phase: CalibrationPhase = 'quiet';
  private phaseAt: number | null = null;
  private quiet: number[] = [];
  private quietRetries = 0;
  private noise = 0;
  private index = 0;
  private window: { at: number; matched: number; samples: CalibrationSample[] } | null = null;
  private wrongFrames = 0;
  private measures: StringMeasure[] = [];
  private skipped: number[] = [];
  private peak = 0;
  private strumAt: number | null = null;
  private hint: CalibrationState['hint'] = 'none';
  private result: CalibrationResult | null = null;
  private lastAt = 0;

  constructor(private readonly strings: CalibrationString[]) {}

  push(s: CalibrationSample): void {
    this.lastAt = s.timestamp;
    this.phaseAt ??= s.timestamp;
    if (this.phase === 'quiet') this.pushQuiet(s, this.phaseAt);
    else if (this.phase === 'strings') this.pushString(s);
    else if (this.phase === 'strum') this.pushStrum(s, this.phaseAt);
  }

  /** Пропустить струну, которой нет или которую не слышно, либо громкий удар */
  skip(): void {
    if (this.phase === 'strings') {
      this.skipped.push(this.strings[this.index].stringNumber);
      this.nextString();
    } else if (this.phase === 'strum') {
      this.finish();
    }
  }

  get state(): CalibrationState {
    const since = this.phaseAt === null ? 0 : this.lastAt - this.phaseAt;
    const progress =
      this.phase === 'quiet'
        ? since / (SETTLE_MS + QUIET_MS)
        : this.phase === 'strings'
          ? this.window
            ? (this.lastAt - this.window.at) / STRING_MS
            : 0
          : this.phase === 'strum'
            ? this.strumAt === null
              ? 0
              : (this.lastAt - this.strumAt) / STRUM_MS
            : 1;
    return {
      phase: this.phase,
      progress: clamp(progress, 0, 1),
      target: this.phase === 'strings' ? this.strings[this.index] : null,
      finishedStrings: this.measures.map((m) => m.stringNumber),
      skippedStrings: [...this.skipped],
      hint: this.hint,
      result: this.result,
    };
  }

  private enter(phase: CalibrationPhase): void {
    this.phase = phase;
    this.phaseAt = null;
    this.hint = 'none';
  }

  private pushQuiet(s: CalibrationSample, startedAt: number): void {
    // Щелчок включения микрофона и касание экрана в замер не берём
    if (s.timestamp - startedAt < SETTLE_MS) return;
    this.quiet.push(s.rawRms);
    if (s.timestamp - startedAt < SETTLE_MS + QUIET_MS) return;

    const typical = quantile(this.quiet, 0.5);
    const loud = quantile(this.quiet, 0.9);
    if (loud > typical * 3 + 0.002 && this.quietRetries < MAX_QUIET_RETRIES) {
      this.quietRetries += 1;
      this.quiet = [];
      this.phaseAt = null;
      this.hint = 'too-loud';
      return;
    }
    this.noise = loud;
    this.enter('strings');
  }

  private pushString(s: CalibrationSample): void {
    this.peak = Math.max(this.peak, s.rawPeak);
    const target = this.strings[this.index];
    const matched =
      s.midi !== null && s.rawRms > this.noise * 1.5 && matchesString(s.midi, target.midi);

    if (!this.window) {
      if (matched) {
        this.window = { at: s.timestamp, matched: 0, samples: [] };
      } else {
        const wrong = s.midi !== null && s.rawRms > this.noise * 3;
        this.wrongFrames = wrong ? this.wrongFrames + 1 : 0;
        // Предыдущая струна ещё звенит — это не ошибка
        const previous = this.strings[this.index - 1];
        const ringing = previous && s.midi !== null && matchesString(s.midi, previous.midi);
        if (this.wrongFrames >= WRONG_NOTE_FRAMES && !ringing) this.hint = 'other-string';
        return;
      }
    }

    const w = this.window;
    w.samples.push(s);
    if (matched) w.matched += 1;
    if (s.timestamp - w.at < STRING_MS) return;

    this.window = null;
    if (w.matched < MIN_MATCHED_FRAMES) return;
    const tail = w.samples.filter((x) => x.timestamp - w.at >= STRING_MS * 0.55);
    this.measures.push({
      stringNumber: target.stringNumber,
      attack: Math.max(...w.samples.map((x) => x.rawRms)),
      sustain: quantile(tail.map((x) => x.rawRms), 0.5),
      clarity: quantile(w.samples.filter((x) => x.midi !== null).map((x) => x.clarity), 0.5),
    });
    this.nextString();
  }

  private nextString(): void {
    this.window = null;
    this.wrongFrames = 0;
    this.hint = 'none';
    this.index += 1;
    if (this.index < this.strings.length) return;
    this.enter(this.measures.length === 0 ? 'failed' : 'strum');
  }

  private pushStrum(s: CalibrationSample, startedAt: number): void {
    if (s.timestamp - startedAt < SETTLE_MS) return;
    const loudest = Math.max(...this.measures.map((m) => m.attack));
    if (this.strumAt === null && s.rawRms > loudest * 0.9) this.strumAt = s.timestamp;
    if (this.strumAt === null) return;
    this.peak = Math.max(this.peak, s.rawPeak);
    if (s.timestamp - this.strumAt >= STRUM_MS) this.finish();
  }

  private finish(): void {
    this.result = computeMicTuning(this.noise, this.measures, this.peak, this.skipped);
    this.enter('done');
  }
}
