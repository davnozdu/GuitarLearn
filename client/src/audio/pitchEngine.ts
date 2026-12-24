import { PitchDetector } from 'pitchy';
import type { InputChannelMode } from '../../../shared/types';
import {
  centsBetweenFrequencies,
  frequencyToExactMidi,
  midiToFrequency,
  midiToNoteInfo,
} from './musicTheory';
import { analyzeChroma, extractGuitarChroma } from './chordEngine';

export interface PitchFrame {
  active: boolean;
  rms: number;             // 0..1 signal level for VU meter & string vibration
  frequency: number | null;
  clarity: number;         // 0..1 harmonic purity (drops when buzzing/muted)
  midi: number | null;
  noteName: string | null; // e.g. "E2"
  ruNoteName: string | null;
  cents: number;           // -50..+50 relative to nearest chromatic note
  buzzing: boolean;        // audible signal but low clarity -> likely fret buzz / muted
  chroma: number[];        // 12-bin normalized chromagram (0=C..11=B) for real-time chord detection
  detectedChord: string | null;
  chordConfidence: number; // 0..1
  timestamp: number;
}

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
}

const ZERO_CHROMA = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

export class GuitarAudioEngine {
  private audioCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private detector: PitchDetector<Float32Array> | null = null;
  private timeBuffer: Float32Array<ArrayBuffer> = new Float32Array(2048);
  private freqBuffer: Float32Array<ArrayBuffer> = new Float32Array(2048);
  private smoothedChroma: number[] = [...ZERO_CHROMA];
  private rafId: number | null = null;

  // Smoothing buffer (median of last 3 frames reduces single-frame octave glitches)
  private freqHistory: number[] = [];

  // Recording state
  private recorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private recordStartTime = 0;

  private noiseGate = 0.015;
  private minClarity = 0.82;
  private inputChannel: InputChannelMode = 'mix';
  private onFrame: ((frame: PitchFrame) => void) | null = null;

  updateConfig(opts: {
    noiseGate?: number;
    minClarity?: number;
    inputChannel?: InputChannelMode;
  }): void {
    if (opts.noiseGate !== undefined) this.noiseGate = opts.noiseGate;
    if (opts.minClarity !== undefined) this.minClarity = opts.minClarity;
    if (opts.inputChannel !== undefined && opts.inputChannel !== this.inputChannel) {
      this.inputChannel = opts.inputChannel;
      if (this.audioCtx && this.sourceNode && this.analyser) {
        this.connectRouting();
      }
    }
  }

  async listInputDevices(): Promise<AudioDeviceOption[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'audioinput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Аудиовход #${idx + 1}`,
      }));
  }

  async start(
    onFrame: (frame: PitchFrame) => void,
    deviceId?: string
  ): Promise<AudioDeviceOption[]> {
    this.stop();
    this.onFrame = onFrame;

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        window.isSecureContext
          ? 'Браузер не поддерживает захват аудио (getUserMedia).'
          : 'Доступ к микрофону заблокирован: откройте тренажёр по HTTPS (или установите локальный сертификат на странице настройки).'
      );
    }

    const baseConstraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 2 },
    };

    const constraints: MediaStreamConstraints = {
      audio: deviceId
        ? { ...baseConstraints, deviceId: { ideal: deviceId } }
        : baseConstraints,
      video: false,
    };

    try {
      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioCtx = new AudioCtx();
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    this.sourceNode = this.audioCtx.createMediaStreamSource(this.stream);
    this.analyser = this.audioCtx.createAnalyser();
    // 4096 gives strong low-frequency resolution down to E2 (82.4 Hz) & clean chord chroma bins
    this.analyser.fftSize = 4096;
    this.analyser.smoothingTimeConstant = 0.25;

    this.timeBuffer = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
    this.freqBuffer = new Float32Array(
      new ArrayBuffer(this.analyser.frequencyBinCount * 4)
    );
    this.detector = PitchDetector.forFloat32Array(this.analyser.fftSize);
    this.detector.minVolumeDecibels = -45;

    this.connectRouting();
    this.loop();

    return this.listInputDevices();
  }

  private connectRouting(): void {
    if (!this.audioCtx || !this.sourceNode || !this.analyser) return;

    try {
      this.sourceNode.disconnect();
    } catch {
      // ignore if not connected
    }

    if (this.inputChannel === 'mix') {
      this.sourceNode.connect(this.analyser);
      return;
    }

    const splitter = this.audioCtx.createChannelSplitter(2);
    const channelIdx = this.inputChannel === 'right' ? 1 : 0;
    this.sourceNode.connect(splitter);
    splitter.connect(this.analyser, channelIdx, 0);
  }

  private loop = (): void => {
    this.rafId = requestAnimationFrame(this.loop);
    if (!this.analyser || !this.detector || !this.audioCtx || !this.onFrame) return;

    this.analyser.getFloatTimeDomainData(this.timeBuffer);
    this.analyser.getFloatFrequencyData(this.freqBuffer);

    let sumSq = 0;
    for (let i = 0; i < this.timeBuffer.length; i++) {
      const v = this.timeBuffer[i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.timeBuffer.length);
    const now = performance.now();

    if (rms < this.noiseGate) {
      this.freqHistory = [];
      for (let i = 0; i < 12; i++) {
        this.smoothedChroma[i] *= 0.65;
      }
      this.onFrame({
        active: false,
        rms,
        frequency: null,
        clarity: 0,
        midi: null,
        noteName: null,
        ruNoteName: null,
        cents: 0,
        buzzing: false,
        chroma: [...this.smoothedChroma],
        detectedChord: null,
        chordConfidence: 0,
        timestamp: now,
      });
      return;
    }

    // Real-time chromagram extraction + EMA smoothing for stable chord strumming recognition
    const rawChroma = extractGuitarChroma(
      this.freqBuffer,
      this.audioCtx.sampleRate,
      this.analyser.fftSize
    );
    for (let i = 0; i < 12; i++) {
      this.smoothedChroma[i] = this.smoothedChroma[i] * 0.55 + rawChroma[i] * 0.45;
    }
    const chordEval = analyzeChroma(this.smoothedChroma);

    const [rawFreq, clarity] = this.detector.findPitch(
      this.timeBuffer,
      this.audioCtx.sampleRate
    );

    const inGuitarRange = rawFreq >= 70 && rawFreq <= 1400;

    if (!inGuitarRange || clarity < Math.max(0.55, this.minClarity - 0.16)) {
      this.onFrame({
        active: true,
        rms,
        frequency: null,
        clarity,
        midi: null,
        noteName: null,
        ruNoteName: null,
        cents: 0,
        buzzing: rms > this.noiseGate * 1.8 && clarity < 0.72 && chordEval.confidence < 0.62,
        chroma: [...this.smoothedChroma],
        detectedChord: chordEval.detectedChord,
        chordConfidence: chordEval.confidence,
        timestamp: now,
      });
      return;
    }

    this.freqHistory.push(rawFreq);
    if (this.freqHistory.length > 3) this.freqHistory.shift();
    const sorted = [...this.freqHistory].sort((a, b) => a - b);
    const smoothFreq = sorted[Math.floor(sorted.length / 2)];

    const exactMidi = frequencyToExactMidi(smoothFreq);
    const nearestMidi = Math.round(exactMidi);
    const targetFreq = midiToFrequency(nearestMidi);
    const cents = Math.round(centsBetweenFrequencies(smoothFreq, targetFreq));
    const noteInfo = midiToNoteInfo(nearestMidi);

    this.onFrame({
      active: true,
      rms,
      frequency: smoothFreq,
      clarity,
      midi: nearestMidi,
      noteName: noteInfo.fullName,
      ruNoteName: `${noteInfo.ruNote}${noteInfo.octave}`,
      cents,
      buzzing: clarity < this.minClarity,
      chroma: [...this.smoothedChroma],
      detectedChord: chordEval.detectedChord,
      chordConfidence: chordEval.confidence,
      timestamp: now,
    });
  };

  startRecording(): void {
    if (!this.stream) {
      throw new Error('Сначала включите микрофон / аудиовход.');
    }
    if (this.recorder && this.recorder.state === 'recording') return;

    const preferredTypes = [
      'audio/mp4;codecs=mp4a.40.2',
      'audio/mp4',
      'audio/webm;codecs=opus',
      'audio/webm',
    ];
    const mimeType = preferredTypes.find(
      (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)
    );

    this.recordedChunks = [];
    this.recordStartTime = performance.now();
    this.recorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType })
      : new MediaRecorder(this.stream);

    this.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.recordedChunks.push(ev.data);
      }
    };
    this.recorder.start(250);
  }

  async stopRecording(): Promise<{ blob: Blob; durationSec: number } | null> {
    if (!this.recorder || this.recorder.state === 'inactive') return null;

    const recorder = this.recorder;
    const durationSec = Math.max(0.5, (performance.now() - this.recordStartTime) / 1000);

    return new Promise((resolve) => {
      recorder.onstop = () => {
        const type = recorder.mimeType || 'audio/webm';
        const blob = new Blob(this.recordedChunks, { type });
        this.recordedChunks = [];
        this.recorder = null;
        resolve({ blob, durationSec });
      };
      recorder.stop();
    });
  }

  isRunning(): boolean {
    return this.stream !== null;
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.recorder && this.recorder.state === 'recording') {
      try {
        this.recorder.stop();
      } catch {
        // ignore
      }
      this.recorder = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.detector = null;
    this.freqHistory = [];
    this.smoothedChroma = [...ZERO_CHROMA];
  }
}
