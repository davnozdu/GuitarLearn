import { useCallback, useEffect, useRef, useState } from 'react';
import type { UserSettings } from '../../../shared/types';
import {
  GuitarAudioEngine,
  type AudioDeviceOption,
  type PitchFrame,
} from './pitchEngine';

const EMPTY_FRAME: PitchFrame = {
  active: false,
  rms: 0,
  frequency: null,
  clarity: 0,
  midi: null,
  noteName: null,
  ruNoteName: null,
  cents: 0,
  buzzing: false,
  chroma: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  detectedChord: null,
  chordConfidence: 0,
  waveform: new Array<number>(48).fill(0),
  timestamp: 0,
};

export function useAudioEngine(settings: UserSettings) {
  const engineRef = useRef<GuitarAudioEngine | null>(null);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devices, setDevices] = useState<AudioDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [frame, setFrame] = useState<PitchFrame>(EMPTY_FRAME);
  const [isRecording, setIsRecording] = useState(false);
  const [rawAudioVerified, setRawAudioVerified] = useState<boolean | null>(null);

  if (!engineRef.current) {
    engineRef.current = new GuitarAudioEngine();
  }

  useEffect(() => {
    engineRef.current?.updateConfig({
      guitarType: settings.guitarType,
      noiseGate: settings.noiseGate,
      minClarity: settings.minClarity,
      inputChannel: settings.inputChannel,
      inputGain: settings.inputGain,
      monitorEnabled: settings.monitorEnabled,
      ampTone: settings.ampTone,
      monitorVolume: settings.monitorVolume,
    });
  }, [
    settings.guitarType,
    settings.noiseGate,
    settings.minClarity,
    settings.inputChannel,
    settings.inputGain,
    settings.monitorEnabled,
    settings.ampTone,
    settings.monitorVolume,
  ]);

  useEffect(() => {
    return () => {
      engineRef.current?.stop();
    };
  }, []);

  const start = useCallback(
    async (deviceId?: string) => {
      const engine = engineRef.current;
      if (!engine) return;
      setConnecting(true);
      setError(null);
      try {
        const targetId = deviceId ?? selectedDeviceId;
        const foundDevices = await engine.start(
          (nextFrame) => setFrame(nextFrame),
          targetId || undefined
        );
        setDevices(foundDevices);
        if (deviceId !== undefined) {
          setSelectedDeviceId(deviceId);
        }
        setRawAudioVerified(engine.isBrowserNoiseSuppressionOff());
        setConnected(true);
      } catch (err) {
        setConnected(false);
        setError(
          err instanceof Error
            ? err.message
            : 'Не удалось подключить микрофон или аудиоинтерфейс.'
        );
      } finally {
        setConnecting(false);
      }
    },
    [selectedDeviceId]
  );

  const stop = useCallback(() => {
    engineRef.current?.stop();
    setConnected(false);
    setIsRecording(false);
    setRawAudioVerified(null);
    setFrame(EMPTY_FRAME);
  }, []);

  const switchDevice = useCallback(
    async (deviceId: string) => {
      setSelectedDeviceId(deviceId);
      if (connected) {
        await start(deviceId);
      }
    },
    [connected, start]
  );

  const startRecording = useCallback(() => {
    engineRef.current?.startRecording();
    setIsRecording(true);
  }, []);

  const stopRecording = useCallback(async () => {
    setIsRecording(false);
    return (await engineRef.current?.stopRecording()) ?? null;
  }, []);

  return {
    connected,
    connecting,
    error,
    devices,
    selectedDeviceId,
    frame,
    isRecording,
    rawAudioVerified,
    start,
    stop,
    switchDevice,
    startRecording,
    stopRecording,
  };
}
