/**
 * Seamless Web Audio Looper Pedal Player:
 * Decodes recorded take Blob, trims cleanly to exact bar duration with 15ms de-click fade,
 * and loops infinitely so the guitarist can jam/solo over their own rhythm track!
 */
export class LooperPlayer {
  private ctx: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private playing = false;
  private volume = 0.75;

  private ensureCtx(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  async loadFromBlob(blob: Blob, targetDurationSec?: number): Promise<number> {
    this.stop();
    const ctx = this.ensureCtx();
    const arr = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arr.slice(0));

    // Optionally trim/normalize length to target bar duration with smooth 15ms edge fades
    const sr = decoded.sampleRate;
    const maxSamples = targetDurationSec
      ? Math.min(decoded.length, Math.max(Math.floor(sr * 0.5), Math.round(targetDurationSec * sr)))
      : decoded.length;

    // Запись часто на доли секунды короче тактов: добиваем тишиной, иначе петля съезжает с ритма
    const loopSamples = targetDurationSec
      ? Math.max(maxSamples, Math.round(targetDurationSec * sr))
      : maxSamples;
    const trimmed = ctx.createBuffer(decoded.numberOfChannels, loopSamples, sr);
    const fadeSamples = Math.min(Math.floor(sr * 0.015), Math.floor(maxSamples / 8));

    for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
      const src = decoded.getChannelData(ch);
      const dst = trimmed.getChannelData(ch);
      for (let i = 0; i < maxSamples; i++) {
        let s = src[i];
        if (i < fadeSamples) {
          s *= i / fadeSamples;
        } else if (i > maxSamples - fadeSamples) {
          s *= (maxSamples - i) / fadeSamples;
        }
        dst[i] = s;
      }
    }

    this.buffer = trimmed;
    return trimmed.duration;
  }

  play(): void {
    if (!this.buffer) return;
    this.stop();
    const ctx = this.ensureCtx();
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    src.loop = true;

    const gain = ctx.createGain();
    gain.gain.value = this.volume;

    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0);

    this.source = src;
    this.gainNode = gain;
    this.playing = true;
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  stop(): void {
    if (this.source) {
      try {
        this.source.stop();
        this.source.disconnect();
      } catch {
        // ignore
      }
      this.source = null;
    }
    this.playing = false;
  }

  clear(): void {
    this.stop();
    this.buffer = null;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  hasLoop(): boolean {
    return this.buffer !== null;
  }

  dispose(): void {
    this.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
