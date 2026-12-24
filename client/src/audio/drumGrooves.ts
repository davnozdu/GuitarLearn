export type DrumPatternId = 'click' | 'rock' | 'shaker' | 'blues' | 'bossa';

export type DrumVoice = 'kick' | 'snare' | 'hihat' | 'openhat' | 'rim' | 'shaker';

export interface DrumPatternMeta {
  id: DrumPatternId;
  label: string;
  shortLabel: string;
  description: string;
  /** Steps per quarter-note beat (2 = 8th notes, 3 = triplets) */
  stepsPerBeat: 2 | 3;
  /** Length of full groove cycle in beats */
  cycleBeats: number;
}

export const DRUM_PATTERNS: DrumPatternMeta[] = [
  {
    id: 'click',
    label: 'Классический клик',
    shortLabel: 'Клик',
    description: 'Точный студийный клик метронома',
    stepsPerBeat: 2,
    cycleBeats: 4,
  },
  {
    id: 'rock',
    label: 'Рок-бит (8-е)',
    shortLabel: 'Рок',
    description: 'Бочка 1/3, рабочий 2/4, ровный хай-хэт — идеально для риффов и пауэр-аккордов',
    stepsPerBeat: 2,
    cycleBeats: 4,
  },
  {
    id: 'shaker',
    label: 'Акустик-шейкер',
    shortLabel: 'Шейкер',
    description: 'Мягкий шейкер и тёплая бочка — не заглушает акустику и классику',
    stepsPerBeat: 2,
    cycleBeats: 4,
  },
  {
    id: 'blues',
    label: 'Блюз-шаффл',
    shortLabel: 'Блюз',
    description: 'Триольное качание (12/8 шаффл) для блюза и пентатоники',
    stepsPerBeat: 3,
    cycleBeats: 4,
  },
  {
    id: 'bossa',
    label: 'Босса-нова',
    shortLabel: 'Босса',
    description: 'Мягкий римшот-клаве и пульсация — великолепно для классики и гиталеле',
    stepsPerBeat: 2,
    cycleBeats: 8, // 2-bar bossa clave (16 eighth-note steps)
  },
];

interface ScheduledDrumHit {
  voice: DrumVoice;
  velocity: number; // 0..1
}

// Reusable cached white-noise buffer per AudioContext to avoid GC spikes during playback
const noiseBufferCache = new WeakMap<AudioContext, AudioBuffer>();

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  let buf = noiseBufferCache.get(ctx);
  if (buf) return buf;
  const length = Math.floor(ctx.sampleRate * 0.4);
  buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBufferCache.set(ctx, buf);
  return buf;
}

/**
 * Pure Web Audio API drum synthesis (zero external samples, sample-accurate scheduling).
 */
export function triggerDrumVoice(
  ctx: AudioContext,
  time: number,
  voice: DrumVoice,
  velocity: number,
  masterVolume: number
): void {
  const vol = Math.max(0.02, Math.min(1, masterVolume)) * Math.max(0.05, Math.min(1, velocity));

  if (voice === 'kick') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, time);
    osc.frequency.exponentialRampToValueAtTime(46, time + 0.09);
    osc.frequency.exponentialRampToValueAtTime(34, time + 0.22);

    gain.gain.setValueAtTime(vol * 0.9, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.24);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.25);
    return;
  }

  if (voice === 'snare') {
    // Filtered noise snap
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1100, time);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(vol * 0.55, time);
    nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.14);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(time);
    noise.stop(time + 0.15);

    // Drum shell body tone
    const osc = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(215, time);
    osc.frequency.exponentialRampToValueAtTime(120, time + 0.07);
    oGain.gain.setValueAtTime(vol * 0.45, time);
    oGain.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.1);
    return;
  }

  if (voice === 'hihat' || voice === 'openhat') {
    const dur = voice === 'openhat' ? 0.16 : 0.042;
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(voice === 'openhat' ? 5400 : 6800, time);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol * (voice === 'openhat' ? 0.34 : 0.26), time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(time);
    noise.stop(time + dur + 0.01);
    return;
  }

  if (voice === 'shaker') {
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(5200, time);
    bp.Q.value = 1.6;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol * 0.32, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.065);
    noise.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(time);
    noise.stop(time + 0.075);
    return;
  }

  // 'rim' (warm wood rimshot / clave for bossa nova)
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(1620, time);
  osc.frequency.exponentialRampToValueAtTime(760, time + 0.028);
  gain.gain.setValueAtTime(vol * 0.52, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.042);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(time);
  osc.stop(time + 0.048);
}

/**
 * Returns the drum hits for a given step inside the groove cycle.
 */
export function getPatternHitsForStep(
  pattern: DrumPatternId,
  cycleStep: number
): ScheduledDrumHit[] {
  if (pattern === 'rock') {
    // 8 eighth-note steps per 4/4 bar (0..7)
    const s = cycleStep % 8;
    const hits: ScheduledDrumHit[] = [
      { voice: s === 7 ? 'openhat' : 'hihat', velocity: s % 2 === 0 ? 0.72 : 0.45 },
    ];
    if (s === 0 || s === 4 || s === 5) {
      hits.push({ voice: 'kick', velocity: s === 5 ? 0.58 : 0.92 });
    }
    if (s === 2 || s === 6) {
      hits.push({ voice: 'snare', velocity: 0.85 });
    }
    return hits;
  }

  if (pattern === 'shaker') {
    // 8 eighth-note steps per 4/4 bar
    const s = cycleStep % 8;
    const hits: ScheduledDrumHit[] = [
      { voice: 'shaker', velocity: s % 2 === 0 ? 0.82 : 0.46 },
    ];
    if (s === 0 || s === 3 || s === 4) {
      hits.push({ voice: 'kick', velocity: s === 0 ? 0.75 : 0.52 });
    }
    if (s === 2 || s === 6) {
      hits.push({ voice: 'rim', velocity: 0.45 });
    }
    return hits;
  }

  if (pattern === 'blues') {
    // 12 triplet steps per 4/4 bar (3 steps per beat: 0,1,2 | 3,4,5 | 6,7,8 | 9,10,11)
    const s = cycleStep % 12;
    const hits: ScheduledDrumHit[] = [];
    // Classic shuffle swing on 1st and 3rd triplet of every beat
    if (s % 3 === 0) {
      hits.push({ voice: 'hihat', velocity: 0.72 });
    } else if (s % 3 === 2) {
      hits.push({ voice: 'hihat', velocity: 0.48 });
    }
    if (s === 0 || s === 6 || s === 8) {
      hits.push({ voice: 'kick', velocity: s === 8 ? 0.55 : 0.88 });
    }
    if (s === 3 || s === 9) {
      hits.push({ voice: 'snare', velocity: 0.82 });
    }
    return hits;
  }

  if (pattern === 'bossa') {
    // 16 eighth-note steps (2-bar Bossa Nova pattern)
    const s = cycleStep % 16;
    const hits: ScheduledDrumHit[] = [
      { voice: 'shaker', velocity: s % 2 === 0 ? 0.55 : 0.34 },
    ];
    // Iconic surdo bass heartbeat (1, 2&, 3, 4&)
    if (s % 4 === 0 || s % 4 === 3) {
      hits.push({ voice: 'kick', velocity: s % 4 === 0 ? 0.76 : 0.56 });
    }
    // Classic 3-2 Bossa Nova rimshot clave: steps 0, 3, 6, 10, 13
    if (s === 0 || s === 3 || s === 6 || s === 10 || s === 13) {
      hits.push({ voice: 'rim', velocity: 0.78 });
    }
    return hits;
  }

  return [];
}

/**
 * Lightweight lookahead groove player for PracticeView and SpeedTrainerView
 * (supports both standard click and live drum patterns with zero drift).
 */
export class GrooveBackingPlayer {
  private ctx: AudioContext | null = null;
  private timerId: number | null = null;
  private running = false;
  private nextStepTime = 0;
  private stepIdx = 0;

  private bpm = 80;
  private pattern: DrumPatternId = 'click';
  private runId = 0;
  private volume = 0.65;
  private onBeat?: (beat1to4: number, perfTimestampMs: number) => void;

  constructor(opts: {
    bpm: number;
    pattern: DrumPatternId;
    volume: number;
    onBeat?: (beat1to4: number, perfTimestampMs: number) => void;
  }) {
    this.bpm = opts.bpm;
    this.pattern = opts.pattern;
    this.volume = opts.volume;
    this.onBeat = opts.onBeat;
  }

  updateConfig(patch: {
    bpm?: number;
    pattern?: DrumPatternId;
    volume?: number;
  }): void {
    if (patch.bpm !== undefined) this.bpm = Math.max(30, Math.min(240, patch.bpm));
    if (patch.pattern !== undefined) this.pattern = patch.pattern;
    if (patch.volume !== undefined) this.volume = patch.volume;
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
    this.stepIdx = 0;
    this.nextStepTime = this.ctx.currentTime + 0.035;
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

  private scheduler(): void {
    if (!this.ctx || !this.running) return;
    const lookahead = 0.1;

    while (this.nextStepTime < this.ctx.currentTime + lookahead) {
      const meta =
        DRUM_PATTERNS.find((p) => p.id === this.pattern) ?? DRUM_PATTERNS[0];
      const stepsPerBeat = meta.stepsPerBeat;
      const totalCycleSteps = meta.cycleBeats * stepsPerBeat;
      const stepInCycle = this.stepIdx % totalCycleSteps;
      const isMainBeat = stepInCycle % stepsPerBeat === 0;
      const beatInBar = (Math.floor(stepInCycle / stepsPerBeat) % 4) + 1;

      if (this.pattern === 'click') {
        if (isMainBeat) {
          const isAccent = beatInBar === 1;
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(isAccent ? 1240 : 860, this.nextStepTime);
          osc.frequency.exponentialRampToValueAtTime(
            isAccent ? 640 : 480,
            this.nextStepTime + 0.032
          );
          gain.gain.setValueAtTime(
            Math.max(0.05, this.volume) * (isAccent ? 0.62 : 0.4),
            this.nextStepTime
          );
          gain.gain.exponentialRampToValueAtTime(0.001, this.nextStepTime + 0.048);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(this.nextStepTime);
          osc.stop(this.nextStepTime + 0.052);
        }
      } else {
        const hits = getPatternHitsForStep(this.pattern, stepInCycle);
        for (const h of hits) {
          triggerDrumVoice(
            this.ctx,
            this.nextStepTime,
            h.voice,
            h.velocity,
            this.volume
          );
        }
      }

      if (isMainBeat && this.onBeat) {
        const delayMs = Math.max(0, (this.nextStepTime - this.ctx.currentTime) * 1000);
        const scheduledPerf = performance.now() + delayMs;
        const runId = this.runId;
        window.setTimeout(() => {
          if (!this.running || runId !== this.runId) return;
          this.onBeat?.(beatInBar, scheduledPerf);
        }, delayMs);
      }

      const secPerBeat = 60 / Math.max(30, this.bpm);
      this.nextStepTime += secPerBeat / stepsPerBeat;
      this.stepIdx += 1;
    }
  }
}
