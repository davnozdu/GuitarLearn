import {
  DRUM_PATTERNS,
  getPatternHitsForStep,
  triggerDrumVoice,
  type DrumPatternId,
} from './drumGrooves';

export type ClickTimbre = 'woodblock' | 'mechanical' | 'digital' | 'drum';
export type BeatLevel = 0 | 1 | 2; // 0 = mute, 1 = normal, 2 = accent
export type Subdivision = 1 | 2 | 3 | 4; // quarter, eighth, triplet, sixteenth

export interface MetronomeTickEvent {
  barIndex: number;
  beatIndex: number;    // 0 .. beatsPerBar-1
  subIndex: number;     // 0 .. subdivision-1
  mutedBar: boolean;
  bpm: number;
  timestampMs: number;  // performance.now() timestamp of this tick
}

export interface MetronomeConfig {
  bpm: number;
  beatsPerBar: number;
  subdivision: Subdivision;
  beatLevels: BeatLevel[];
  timbre: ClickTimbre;
  groovePattern: DrumPatternId;
  volume: number;       // 0..1
  muteEvery4thBar: boolean;
  autoAccelBars: number; // 0 = off, else increment BPM every N bars
  autoAccelStep: number; // +BPM
}

export const TEMPO_MARKINGS: { max: number; label: string; ru: string }[] = [
  { max: 54, label: 'Largo', ru: 'Очень медленно' },
  { max: 66, label: 'Adagio', ru: 'Медленно, спокойно' },
  { max: 84, label: 'Andante', ru: 'Шаг прогулки' },
  { max: 108, label: 'Moderato', ru: 'Умеренно' },
  { max: 132, label: 'Allegro', ru: 'Бодро, быстро' },
  { max: 168, label: 'Vivace', ru: 'Живо, энергично' },
  { max: 999, label: 'Presto', ru: 'Сверхбыстро' },
];

export function getTempoMarking(bpm: number): { label: string; ru: string } {
  return TEMPO_MARKINGS.find((t) => bpm <= t.max) ?? TEMPO_MARKINGS[TEMPO_MARKINGS.length - 1];
}

/**
 * High-precision Web Audio API lookahead metronome scheduler
 * (zero setInterval drift, accurate down to <1ms).
 */
export class PrecisionMetronome {
  private ctx: AudioContext | null = null;
  private timerId: number | null = null;
  private running = false;
  /** Отличает текущий запуск от прошлого: тики, запланированные до «Стоп», не доходят */
  private runId = 0;

  private nextNoteTime = 0;
  private currentBar = 0;
  private currentBeat = 0;
  private currentSub = 0;
  private lastMainBeatMs = 0;

  private config: MetronomeConfig;
  private onTick: (ev: MetronomeTickEvent) => void;
  private onBpmChange?: (newBpm: number) => void;

  constructor(
    initialConfig: MetronomeConfig,
    onTick: (ev: MetronomeTickEvent) => void,
    onBpmChange?: (newBpm: number) => void
  ) {
    this.config = { ...initialConfig };
    this.onTick = onTick;
    this.onBpmChange = onBpmChange;
  }

  updateConfig(patch: Partial<MetronomeConfig>): void {
    this.config = { ...this.config, ...patch };
    if (this.currentBeat >= this.config.beatsPerBar) {
      this.currentBeat = 0;
      this.currentSub = 0;
    }
  }

  start(): void {
    if (this.running) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    this.running = true;
    this.runId += 1;
    this.currentBar = 0;
    this.currentBeat = 0;
    this.currentSub = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.04;
    this.lastMainBeatMs = performance.now() + 40;

    this.timerId = window.setInterval(() => this.scheduler(), 25);
  }

  stop(): void {
    this.running = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  dispose(): void {
    this.stop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  /**
   * Signed offset in milliseconds relative to nearest quarter beat (- early, + late)
   */
  getDeltaFromNearestBeatMs(nowMs = performance.now()): number | null {
    if (!this.running || this.lastMainBeatMs === 0) return null;
    const beatMs = (60 / Math.max(30, this.config.bpm)) * 1000;
    let diff = (nowMs - this.lastMainBeatMs) % beatMs;
    if (diff < 0) diff += beatMs;
    if (diff > beatMs / 2) diff -= beatMs;
    return Math.round(diff);
  }

  private scheduler(): void {
    if (!this.ctx || !this.running) return;
    const lookaheadSec = 0.1;

    while (this.nextNoteTime < this.ctx.currentTime + lookaheadSec) {
      this.scheduleSubNote(this.nextNoteTime);
      this.advanceStep();
    }
  }

  private scheduleSubNote(audioTime: number): void {
    if (!this.ctx) return;
    const { beatLevels, timbre, groovePattern, volume, muteEvery4thBar, bpm } = this.config;
    const barIdx = this.currentBar;
    const beatIdx = this.currentBeat;
    const subIdx = this.currentSub;

    const mutedBar = muteEvery4thBar && barIdx % 4 === 3;
    const level: BeatLevel = beatLevels[beatIdx] ?? (beatIdx === 0 ? 2 : 1);

    if (!mutedBar) {
      if (groovePattern && groovePattern !== 'click') {
        const meta =
          DRUM_PATTERNS.find((p) => p.id === groovePattern) ?? DRUM_PATTERNS[0];
        const stepsPerBeat = meta.stepsPerBeat;
        const cycleStep = (barIdx * this.config.beatsPerBar + beatIdx) * stepsPerBeat + subIdx;
        const hits = getPatternHitsForStep(groovePattern, cycleStep);
        for (const h of hits) {
          triggerDrumVoice(this.ctx, audioTime, h.voice, h.velocity, volume);
        }
      } else if (level > 0) {
        const isAccent = subIdx === 0 && level === 2;
        const isSub = subIdx > 0;
        this.triggerClickSound(this.ctx, audioTime, timbre, volume, isAccent, isSub);
      }
    }

    const delayMs = Math.max(0, (audioTime - this.ctx.currentTime) * 1000);
    const scheduledPerfMs = performance.now() + delayMs;
    if (subIdx === 0) {
      this.lastMainBeatMs = scheduledPerfMs;
    }

    const runId = this.runId;
    window.setTimeout(() => {
      if (!this.running || runId !== this.runId) return;
      this.onTick({
        barIndex: barIdx,
        beatIndex: beatIdx,
        subIndex: subIdx,
        mutedBar,
        bpm,
        timestampMs: scheduledPerfMs,
      });
    }, delayMs);
  }

  private advanceStep(): void {
    const secondsPerBeat = 60 / Math.max(30, this.config.bpm);
    const activeSub =
      this.config.groovePattern && this.config.groovePattern !== 'click'
        ? (DRUM_PATTERNS.find((p) => p.id === this.config.groovePattern)?.stepsPerBeat ?? 2)
        : this.config.subdivision;
    this.nextNoteTime += secondsPerBeat / activeSub;

    this.currentSub += 1;
    if (this.currentSub >= activeSub) {
      this.currentSub = 0;
      this.currentBeat += 1;
      if (this.currentBeat >= this.config.beatsPerBar) {
        this.currentBeat = 0;
        this.currentBar += 1;

        // Auto-accelerate BPM every N bars if enabled
        if (
          this.config.autoAccelBars > 0 &&
          this.currentBar % this.config.autoAccelBars === 0
        ) {
          const nextBpm = Math.min(240, this.config.bpm + this.config.autoAccelStep);
          if (nextBpm !== this.config.bpm) {
            this.config.bpm = nextBpm;
            this.onBpmChange?.(nextBpm);
          }
        }
      }
    }
  }

  private triggerClickSound(
    ctx: AudioContext,
    time: number,
    timbre: ClickTimbre,
    volume: number,
    isAccent: boolean,
    isSub: boolean
  ): void {
    const master = Math.max(0.05, Math.min(1, volume)) * (isSub ? 0.35 : isAccent ? 0.72 : 0.48);

    if (timbre === 'drum') {
      // Short filtered noise burst (hi-hat / rimshot feel)
      const dur = isAccent ? 0.055 : 0.03;
      const bufSize = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.28));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isAccent ? 1800 : isSub ? 5200 : 3200, time);
      bp.Q.value = isAccent ? 1.8 : 2.5;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(master * 0.9, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

      noise.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      noise.start(time);
      return;
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (timbre === 'woodblock') {
      osc.type = 'triangle';
      const base = isAccent ? 1240 : isSub ? 660 : 860;
      osc.frequency.setValueAtTime(base, time);
      osc.frequency.exponentialRampToValueAtTime(base * 0.55, time + 0.032);
      gain.gain.setValueAtTime(master, time);
      gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.048);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(time);
      osc.stop(time + 0.05);
    } else if (timbre === 'mechanical') {
      osc.type = 'square';
      const base = isAccent ? 2100 : isSub ? 1100 : 1550;
      osc.frequency.setValueAtTime(base, time);
      osc.frequency.exponentialRampToValueAtTime(420, time + 0.014);
      gain.gain.setValueAtTime(master * 0.65, time);
      gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.02);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(time);
      osc.stop(time + 0.024);
    } else {
      // 'digital' sine beep
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isAccent ? 1480 : isSub ? 740 : 988, time);
      gain.gain.setValueAtTime(master * 0.6, time);
      gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.055);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(time);
      osc.stop(time + 0.06);
    }
  }
}
