import { PitchDetector } from 'pitchy';
import type { AmpTone, GuitarType, InputChannelMode } from '../../../shared/types';
import {
  centsBetweenFrequencies,
  frequencyToExactMidi,
  midiToFrequency,
  midiToNoteInfo,
} from './musicTheory';
import { extractGuitarChroma, looksLikeChord } from './chordEngine';
import { SPECTRAL_WINDOW, StringOnsetDetector } from './onsetDetector';
import { STRUCK_WINDOW, identifyStruckNote } from './struckNote';
import { getReferenceSoundingUntil } from './synth';

export interface PitchFrame {
  active: boolean;
  rms: number;             // 0..1 signal level for VU meter & string vibration
  /** Громкость и пик самого входа, без программного усиления (для калибровки) */
  rawRms: number;
  rawPeak: number;
  frequency: number | null;
  clarity: number;         // 0..1 harmonic purity (drops when buzzing/muted)
  midi: number | null;
  noteName: string | null; // e.g. "E2"
  ruNoteName: string | null;
  cents: number;           // -50..+50 relative to nearest chromatic note
  buzzing: boolean;        // audible signal but low clarity -> likely fret buzz / muted
  chroma: number[];        // 12-bin normalized chromagram (0=C..11=B) for real-time chord detection
  /** Счётчик щипков/ударов: увеличивается на каждом новом */
  onsetId: number;
  /** Время последнего щипка (performance.now) */
  onsetAt: number;
  /** Нота последнего щипка, даже если другие струны ещё звенят (перебор) */
  struckMidi: number | null;
  waveform: number[];      // 48 normalized samples (-1..1) for live oscilloscope
  timestamp: number;
}

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
}

const ZERO_CHROMA = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const WAVEFORM_POINTS = 48;
/** ~30–40 кадров в секунду: этого хватает для нот, а интерфейс не перерисовывается впустую */
const MIN_FRAME_MS = 24;
/** Чуть ниже D2 (Drop D), чтобы слышать и сильно спущенную 6-ю струну */
const MIN_PITCH_HZ = 55;
const MAX_PITCH_HZ = 1850;
/** Через сколько после щипка окно анализа заполнено новой нотой и сколько она остаётся в кадре */
const STRUCK_READY_MS = 165;
const STRUCK_HOLD_MS = 450;
const SAME_STRIKE_MS = 110;

function downsampleWaveform(buf: Float32Array, points = WAVEFORM_POINTS): number[] {
  const out = new Array<number>(points);
  // Sample the middle 1024 frames (~23 ms at 44.1 kHz — roughly 2–5 guitar wave cycles)
  const span = Math.min(buf.length, 1024);
  const step = span / points;
  for (let i = 0; i < points; i++) {
    const idx = Math.floor(i * step);
    const val = buf[idx] ?? 0;
    out[i] = Math.max(-1, Math.min(1, val * 2.2));
  }
  return out;
}

function peakOf(buf: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
  return peak;
}

function rmsOf(buf: Float32Array, from: number): number {
  let sum = 0;
  for (let i = from; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / Math.max(1, buf.length - from));
}

function makeAmpDriveCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    // Soft warm tube-like tanh saturation
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

/** Запуск отменён более новым действием пользователя — это не ошибка */
export class StartCancelledError extends Error {}

function describeInputError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Доступ к микрофону запрещён. Нажмите на значок замка в адресной строке, разрешите микрофон и попробуйте снова.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Микрофон или аудиокарта не найдены. Проверьте подключение и попробуйте снова.';
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'Микрофон занят другой программой. Закройте её и попробуйте снова.';
  }
  return 'Не удалось подключить микрофон или аудиоинтерфейс.';
}

export class GuitarAudioEngine {
  private audioCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private inputGainNode: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  // Optional zero-latency electric guitar headphone monitor / mini-amp chain
  private monitorHp: BiquadFilterNode | null = null;
  private monitorShaper: WaveShaperNode | null = null;
  private monitorCab: BiquadFilterNode | null = null;
  private monitorGainNode: GainNode | null = null;

  private detector: PitchDetector<Float32Array> | null = null;
  private timeBuffer: Float32Array<ArrayBuffer> = new Float32Array(2048);
  private freqBuffer: Float32Array<ArrayBuffer> = new Float32Array(2048);
  private smoothedChroma: number[] = [...ZERO_CHROMA];
  private rafId: number | null = null;
  private freqHistory: number[] = [];
  private readonly onsetDetector = new StringOnsetDetector();
  private onsetId = 0;
  /** Длинный буфер и его копии за последние кадры: нужен звук до щипка */
  private longAnalyser: AnalyserNode | null = null;
  private longHistory: Float32Array<ArrayBuffer>[] = [];
  private beforeStrike: Float32Array | null = null;
  private strikeAt = 0;
  private struckMidi: number | null = null;
  private lastFrameAt = 0;
  private startToken = 0;
  /** Вход пропал сам: выдернули USB-карту или отозвали разрешение */
  onInputLost: (() => void) | null = null;

  // Recording state
  private recorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private recordStartTime = 0;

  private guitarType: GuitarType = 'classical';
  private noiseGate = 0.01;
  private minClarity = 0.78;
  private inputChannel: InputChannelMode = 'mix';
  private inputGain = 1.35;
  private monitorEnabled = false;
  private ampTone: AmpTone = 'clean';
  private monitorVolume = 0.5;
  private onFrame: ((frame: PitchFrame) => void) | null = null;

  updateConfig(opts: {
    guitarType?: GuitarType;
    noiseGate?: number;
    minClarity?: number;
    inputChannel?: InputChannelMode;
    inputGain?: number;
    monitorEnabled?: boolean;
    ampTone?: AmpTone;
    monitorVolume?: number;
  }): void {
    let needReconnect = false;
    if (opts.guitarType !== undefined && opts.guitarType !== this.guitarType) {
      this.guitarType = opts.guitarType;
      // Safety: immediately mute live monitor if switched away from electric guitar
      if (this.guitarType !== 'electric') {
        this.monitorEnabled = false;
      }
      needReconnect = true;
    }
    if (opts.noiseGate !== undefined) this.noiseGate = opts.noiseGate;
    if (opts.minClarity !== undefined) this.minClarity = opts.minClarity;
    if (opts.inputGain !== undefined) {
      this.inputGain = Math.max(0.25, Math.min(5, opts.inputGain));
      if (this.inputGainNode && this.audioCtx) {
        this.inputGainNode.gain.setTargetAtTime(this.inputGain, this.audioCtx.currentTime, 0.02);
      }
    }
    if (opts.inputChannel !== undefined && opts.inputChannel !== this.inputChannel) {
      this.inputChannel = opts.inputChannel;
      needReconnect = true;
    }
    if (opts.monitorEnabled !== undefined) {
      const allowed = this.guitarType === 'electric' ? opts.monitorEnabled : false;
      if (allowed !== this.monitorEnabled) {
        this.monitorEnabled = allowed;
        needReconnect = true;
      }
    }
    if (opts.ampTone !== undefined && opts.ampTone !== this.ampTone) {
      this.ampTone = opts.ampTone;
      this.updateMonitorParams();
    }
    if (opts.monitorVolume !== undefined) {
      this.monitorVolume = Math.max(0, Math.min(1, opts.monitorVolume));
      this.updateMonitorParams();
    }

    if (needReconnect && this.audioCtx && this.sourceNode && this.analyser) {
      this.connectRouting();
    }
  }

  private updateMonitorParams(): void {
    if (!this.audioCtx || !this.monitorShaper || !this.monitorCab || !this.monitorGainNode) return;
    if (this.ampTone === 'crunch') {
      this.monitorShaper.curve = makeAmpDriveCurve(6.5);
      this.monitorCab.frequency.setTargetAtTime(2900, this.audioCtx.currentTime, 0.02);
    } else {
      this.monitorShaper.curve = makeAmpDriveCurve(1.3);
      this.monitorCab.frequency.setTargetAtTime(4200, this.audioCtx.currentTime, 0.02);
    }
    const targetVol = this.monitorEnabled && this.guitarType === 'electric'
      ? this.monitorVolume * 0.65
      : 0;
    this.monitorGainNode.gain.setTargetAtTime(targetVol, this.audioCtx.currentTime, 0.02);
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

    // Critical for guitar: disable ALL browser voice processing (standard + legacy Chromium flags)
    // so sustained guitar notes & gentle plucks are NEVER suppressed!
    const rawNoProcess: MediaTrackConstraints & Record<string, unknown> = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      googEchoCancellation: false,
      googNoiseSuppression: false,
      googAutoGainControl: false,
      googHighpassFilter: false,
    };

    const fullConstraints: MediaStreamConstraints = {
      audio: deviceId
        ? { ...rawNoProcess, channelCount: { ideal: 2 }, deviceId: { ideal: deviceId } }
        : { ...rawNoProcess, channelCount: { ideal: 2 } },
      video: false,
    };

    const token = this.startToken;
    const plainRaw: MediaStreamConstraints = {
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    };
    const stream = await this.requestStream([
      fullConstraints,
      plainRaw,
      { audio: true, video: false },
    ]);
    // Пока ждали разрешения, вход выключили или запустили заново
    if (token !== this.startToken) {
      stream.getTracks().forEach((t) => t.stop());
      throw new StartCancelledError();
    }
    this.stream = stream;

    try {
      await this.buildGraph(stream);
    } catch (err) {
      if (token === this.startToken) this.stop();
      throw err;
    }
    if (token !== this.startToken) throw new StartCancelledError();
    this.loop();
    return this.listInputDevices();
  }

  private async requestStream(attempts: MediaStreamConstraints[]): Promise<MediaStream> {
    let lastError: unknown = null;
    for (const constraints of attempts) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch (err) {
        lastError = err;
        const name = err instanceof DOMException ? err.name : '';
        // Отказ пользователя или занятый/отсутствующий вход другими параметрами не исправить
        if (name === 'NotAllowedError' || name === 'SecurityError') break;
      }
    }
    throw new Error(describeInputError(lastError));
  }

  private async buildGraph(stream: MediaStream): Promise<void> {
    // Double-enforce raw audio constraints on active track where supported
    const audioTrack = stream.getAudioTracks()[0];
    audioTrack?.addEventListener('ended', () => {
      if (this.stream !== stream) return;
      this.stop();
      this.onInputLost?.();
    });
    if (audioTrack?.applyConstraints) {
      audioTrack
        .applyConstraints({
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        })
        .catch(() => {});
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioCtx = new AudioCtx({ latencyHint: 'interactive' });
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    this.sourceNode = this.audioCtx.createMediaStreamSource(stream);
    this.inputGainNode = this.audioCtx.createGain();
    this.inputGainNode.gain.value = this.inputGain;

    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 4096;
    this.analyser.smoothingTimeConstant = 0.25;
    this.longAnalyser = this.audioCtx.createAnalyser();
    this.longAnalyser.fftSize = STRUCK_WINDOW;
    this.analyser.connect(this.longAnalyser);

    // Electric guitar mini-amp monitoring nodes
    this.monitorHp = this.audioCtx.createBiquadFilter();
    this.monitorHp.type = 'highpass';
    this.monitorHp.frequency.value = 72;

    this.monitorShaper = this.audioCtx.createWaveShaper();
    this.monitorShaper.oversample = '2x';

    this.monitorCab = this.audioCtx.createBiquadFilter();
    this.monitorCab.type = 'lowpass';
    this.monitorCab.Q.value = 0.85;

    this.monitorGainNode = this.audioCtx.createGain();
    this.monitorGainNode.gain.value = 0;

    this.timeBuffer = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
    this.freqBuffer = new Float32Array(
      new ArrayBuffer(this.analyser.frequencyBinCount * 4)
    );
    this.detector = PitchDetector.forFloat32Array(this.analyser.fftSize);
    // -58 dB allows quiet nylon/guitalele sustained notes to ring naturally without cutting off
    this.detector.minVolumeDecibels = -58;

    this.connectRouting();
  }

  /** После блокировки экрана или звонка браузер усыпляет AudioContext */
  resumeIfSuspended(): void {
    if (this.audioCtx && this.audioCtx.state !== 'running' && this.audioCtx.state !== 'closed') {
      void this.audioCtx.resume().catch(() => {});
    }
  }

  private connectRouting(): void {
    if (!this.audioCtx || !this.sourceNode || !this.inputGainNode || !this.analyser) return;

    try {
      this.sourceNode.disconnect();
      this.inputGainNode.disconnect();
      this.monitorGainNode?.disconnect();
    } catch {
      // ignore if not connected
    }

    // Channel selection into input preamp gain
    const channels = this.stream?.getAudioTracks()[0]?.getSettings?.().channelCount ?? 2;
    // У моно-входа нет второго канала: «Вх.2» дал бы тишину
    if (this.inputChannel === 'mix' || channels < 2) {
      this.sourceNode.connect(this.inputGainNode);
    } else {
      const splitter = this.audioCtx.createChannelSplitter(2);
      const channelIdx = this.inputChannel === 'right' ? 1 : 0;
      this.sourceNode.connect(splitter);
      splitter.connect(this.inputGainNode, channelIdx, 0);
    }

    // Always feed clean gained signal into pitch/chord analyser
    this.inputGainNode.connect(this.analyser);

    // Optional headphone monitoring ONLY for electric guitar
    if (
      this.guitarType === 'electric' &&
      this.monitorEnabled &&
      this.monitorHp &&
      this.monitorShaper &&
      this.monitorCab &&
      this.monitorGainNode
    ) {
      this.inputGainNode.connect(this.monitorHp);
      this.monitorHp.connect(this.monitorShaper);
      this.monitorShaper.connect(this.monitorCab);
      this.monitorCab.connect(this.monitorGainNode);
      this.monitorGainNode.connect(this.audioCtx.destination);
      this.updateMonitorParams();
    }
  }

  private loop = (): void => {
    this.rafId = requestAnimationFrame(this.loop);
    if (!this.analyser || !this.detector || !this.audioCtx || !this.onFrame) return;

    const now = performance.now();
    if (now - this.lastFrameAt < MIN_FRAME_MS) return;
    this.lastFrameAt = now;

    this.analyser.getFloatTimeDomainData(this.timeBuffer);
    this.analyser.getFloatFrequencyData(this.freqBuffer);

    const rms = rmsOf(this.timeBuffer, 0);
    const waveform = downsampleWaveform(this.timeBuffer);
    if (
      this.onsetDetector.push(
        this.timeBuffer.subarray(this.timeBuffer.length - SPECTRAL_WINDOW),
        rmsOf(this.timeBuffer, this.timeBuffer.length - 1024),
        now,
        this.noiseGate
      )
    ) {
      this.onsetId += 1;
      this.struckMidi = null;
      // Второе срабатывание на том же щипке не должно подменить звук «до» звуком самой ноты
      if (!this.beforeStrike || now - this.strikeAt >= SAME_STRIKE_MS) {
        this.strikeAt = now;
        this.beforeStrike = this.longHistory[0]?.slice() ?? null;
      }
    }
    this.trackStruckNote(now);

    const base = {
      rms,
      rawRms: rms / this.inputGain,
      rawPeak: peakOf(this.timeBuffer) / this.inputGain,
      waveform,
      onsetId: this.onsetId,
      onsetAt: this.strikeAt,
      struckMidi: this.struckMidi,
      timestamp: now,
      frequency: null,
      midi: null,
      noteName: null,
      ruNoteName: null,
      cents: 0,
    };

    // Из динамиков звучит нота самого тренажёра: микрофон слышит её, а не гитару
    const referenceSounding = now < getReferenceSoundingUntil();
    if (rms < this.noiseGate || referenceSounding) {
      this.freqHistory = [];
      for (let i = 0; i < 12; i++) {
        this.smoothedChroma[i] *= referenceSounding ? 0 : 0.65;
      }
      this.onFrame({
        ...base,
        struckMidi: null,
        active: false,
        clarity: 0,
        buzzing: false,
        chroma: [...this.smoothedChroma],
      });
      return;
    }

    const rawChroma = extractGuitarChroma(
      this.freqBuffer,
      this.audioCtx.sampleRate,
      this.analyser.fftSize
    );
    for (let i = 0; i < 12; i++) {
      this.smoothedChroma[i] = this.smoothedChroma[i] * 0.4 + rawChroma[i] * 0.6;
    }

    const [rawFreq, clarity] = this.detector.findPitch(
      this.timeBuffer,
      this.audioCtx.sampleRate
    );
    const inGuitarRange = rawFreq >= MIN_PITCH_HZ && rawFreq <= MAX_PITCH_HZ;

    if (!inGuitarRange || clarity < Math.max(0.55, this.minClarity - 0.16)) {
      this.freqHistory = [];
      this.onFrame({
        ...base,
        active: true,
        clarity,
        // Аккорд тоже даёт низкую «чистоту» одной ноты — это не дребезг
        buzzing: rms > this.noiseGate * 1.8 && clarity < 0.72 && !looksLikeChord(this.smoothedChroma),
        chroma: [...this.smoothedChroma],
      });
      return;
    }

    this.freqHistory.push(rawFreq);
    if (this.freqHistory.length > 3) this.freqHistory.shift();
    const sorted = [...this.freqHistory].sort((a, b) => a - b);
    const smoothFreq = sorted[Math.floor(sorted.length / 2)];

    const nearestMidi = Math.round(frequencyToExactMidi(smoothFreq));
    const noteInfo = midiToNoteInfo(nearestMidi);

    this.onFrame({
      ...base,
      active: true,
      frequency: smoothFreq,
      clarity,
      midi: nearestMidi,
      noteName: noteInfo.fullName,
      ruNoteName: `${noteInfo.ruNote}${noteInfo.octave}`,
      cents: Math.round(centsBetweenFrequencies(smoothFreq, midiToFrequency(nearestMidi))),
      buzzing: clarity < this.minClarity,
      chroma: [...this.smoothedChroma],
    });
  };

  private trackStruckNote(now: number): void {
    if (!this.longAnalyser || !this.audioCtx) return;
    const buf =
      this.longHistory.length >= 4
        ? this.longHistory.shift()!
        : new Float32Array(new ArrayBuffer(STRUCK_WINDOW * 4));
    this.longAnalyser.getFloatTimeDomainData(buf);
    this.longHistory.push(buf);

    const sinceStrike = now - this.strikeAt;
    if (this.beforeStrike && sinceStrike >= STRUCK_READY_MS) {
      this.struckMidi = identifyStruckNote(this.beforeStrike, buf, this.audioCtx.sampleRate);
      this.beforeStrike = null;
    }
    if (sinceStrike > STRUCK_READY_MS + STRUCK_HOLD_MS) this.struckMidi = null;
  }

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

  /** Название фактически открытого входа: по нему выбирается профиль калибровки */
  getInputLabel(): string {
    // Некоторые браузеры скрывают название: без запасного имени калибровку негде сохранить
    return this.stream ? this.stream.getAudioTracks()[0]?.label || 'Микрофон' : '';
  }

  /** Система всё ещё обрабатывает звук, хотя мы просили этого не делать */
  isInputProcessed(): boolean {
    const s = this.stream?.getAudioTracks()[0]?.getSettings?.();
    return Boolean(s && (s.autoGainControl || s.noiseSuppression || s.echoCancellation));
  }

  /** Returns true if browser confirmed noiseSuppression is disabled on active mic track */
  isBrowserNoiseSuppressionOff(): boolean | null {
    const track = this.stream?.getAudioTracks()[0];
    if (!track?.getSettings) return null;
    const s = track.getSettings();
    if (typeof s.noiseSuppression === 'boolean') {
      return s.noiseSuppression === false;
    }
    return null;
  }

  stop(): void {
    this.startToken += 1;
    this.onsetDetector.reset();
    this.longHistory = [];
    this.beforeStrike = null;
    this.struckMidi = null;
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
    this.inputGainNode = null;
    this.monitorHp = null;
    this.monitorShaper = null;
    this.monitorCab = null;
    this.monitorGainNode = null;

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
