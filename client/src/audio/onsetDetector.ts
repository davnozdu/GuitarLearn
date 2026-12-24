import { magnitudeSpectrum } from './struckNote';

const HISTORY_MS = 120;
const RISE = 1.6;
const MIN_GAP_MS = 90;

/** Ловит сам момент щипка/удара: резкий рост громкости относительно недавнего минимума. */
export class OnsetDetector {
  private history: { t: number; level: number }[] = [];
  private lastOnsetAt = -Infinity;

  push(level: number, now: number, noiseGate: number): boolean {
    this.history = this.history.filter((h) => now - h.t <= HISTORY_MS);
    const floor = this.history.length > 0 ? Math.min(...this.history.map((h) => h.level)) : null;
    this.history.push({ t: now, level });
    if (floor === null || level < Math.max(noiseGate * 1.4, 0.004)) return false;
    if (level < floor * RISE || now - this.lastOnsetAt < MIN_GAP_MS) return false;
    this.lastOnsetAt = now;
    this.history = [{ t: now, level }];
    return true;
  }

  reset(): void {
    this.history = [];
    this.lastOnsetAt = -Infinity;
  }
}

export const SPECTRAL_WINDOW = 2048;
const FLUX_THRESHOLD = 0.12;
const COMPARE_AFTER_MS = 45;
const SPECTRUM_HISTORY_MS = 160;
const FIRST_BIN = 3;
const LAST_BIN = 180;

/**
 * Щипок одной струны, пока звенят другие, почти не меняет общую громкость (рост около 1,4 раза),
 * зато в спектре появляются новые частоты. Работает в паре с OnsetDetector, который быстрее.
 */
export class StringOnsetDetector {
  private readonly level = new OnsetDetector();
  private history: { t: number; mag: Float64Array }[] = [];
  private armed = true;
  private lastOnsetAt = -Infinity;

  /** recent — последние SPECTRAL_WINDOW отсчётов, level — громкость самого их конца */
  push(recent: Float32Array, level: number, now: number, noiseGate: number): boolean {
    const byLevel = this.level.push(level, now, noiseGate);

    const mag = magnitudeSpectrum(recent);
    this.history = this.history.filter((h) => now - h.t <= SPECTRUM_HISTORY_MS);
    const old = this.history.filter((h) => now - h.t >= COMPARE_AFTER_MS);
    this.history.push({ t: now, mag });
    let rise = 0;
    let total = 0;
    for (let i = FIRST_BIN; i < LAST_BIN; i++) {
      let before = 0;
      for (const h of old) before = Math.max(before, h.mag[i - 1], h.mag[i], h.mag[i + 1]);
      rise += Math.max(0, mag[i] - before * 1.1);
      total += mag[i];
    }
    const flux = old.length > 0 && total > 0 ? rise / total : 0;

    if (byLevel) {
      this.armed = false;
      this.lastOnsetAt = now;
      return true;
    }
    if (flux < FLUX_THRESHOLD * 0.6) this.armed = true;
    if (
      !this.armed ||
      flux <= FLUX_THRESHOLD ||
      level < Math.max(noiseGate * 1.4, 0.004) ||
      now - this.lastOnsetAt < MIN_GAP_MS
    ) {
      return false;
    }
    this.armed = false;
    this.lastOnsetAt = now;
    return true;
  }

  reset(): void {
    this.level.reset();
    this.history = [];
    this.armed = true;
    this.lastOnsetAt = -Infinity;
  }
}
