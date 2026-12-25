import { useCallback, useEffect, useRef, useState } from 'react';
import type { UserSettings } from '../../../shared/types';
import {
  GuitarAudioEngine,
  StartCancelledError,
  type AudioDeviceOption,
  type PitchFrame,
} from './pitchEngine';

export const EMPTY_FRAME: PitchFrame = {
  active: false,
  rms: 0,
  rawRms: 0,
  rawPeak: 0,
  frequency: null,
  clarity: 0,
  midi: null,
  noteName: null,
  ruNoteName: null,
  cents: 0,
  buzzing: false,
  chroma: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  onsetId: 0,
  onsetAt: 0,
  struckMidi: null,
  waveform: new Array<number>(48).fill(0),
  timestamp: 0,
};

export function useAudioEngine(settings: UserSettings) {
  const engineRef = useRef<GuitarAudioEngine | null>(null);
  const startingRef = useRef(false);
  const attemptRef = useRef(0);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devices, setDevices] = useState<AudioDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [frame, setFrame] = useState<PitchFrame>(EMPTY_FRAME);
  const [isRecording, setIsRecording] = useState(false);
  const [rawAudioVerified, setRawAudioVerified] = useState<boolean | null>(null);
  const [inputLabel, setInputLabel] = useState('');
  const [inputProcessed, setInputProcessed] = useState(false);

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
    const engine = engineRef.current;
    if (!engine) return;
    engine.onInputLost = () => {
      setConnected(false);
      setIsRecording(false);
      setRawAudioVerified(null);
      setFrame(EMPTY_FRAME);
      setError('Аудиовход отключился. Проверьте микрофон или USB-карту и включите его снова.');
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') engine.resumeIfSuspended();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      engine.onInputLost = null;
      engine.stop();
    };
  }, []);

  const start = useCallback(
    async (deviceId?: string) => {
      const engine = engineRef.current;
      if (!engine) return;
      // Обычное «включить» при уже работающем или включающемся входе ничего не перезапускает
      if (deviceId === undefined && (engine.isRunning() || startingRef.current)) return;
      startingRef.current = true;
      const attempt = ++attemptRef.current;
      setConnecting(true);
      setError(null);
      try {
        const targetId = deviceId ?? selectedDeviceId;
        const foundDevices = await engine.start(
          (nextFrame) => setFrame(nextFrame),
          targetId || undefined
        );
        if (attempt !== attemptRef.current) return;
        setDevices(foundDevices);
        if (deviceId !== undefined) {
          setSelectedDeviceId(deviceId);
        }
        setRawAudioVerified(engine.isBrowserNoiseSuppressionOff());
        setInputLabel(engine.getInputLabel());
        setInputProcessed(engine.isInputProcessed());
        setConnected(true);
      } catch (err) {
        if (err instanceof StartCancelledError || attempt !== attemptRef.current) return;
        setConnected(false);
        setError(
          err instanceof Error
            ? err.message
            : 'Не удалось подключить микрофон или аудиоинтерфейс.'
        );
      } finally {
        if (attempt === attemptRef.current) {
          startingRef.current = false;
          setConnecting(false);
        }
      }
    },
    [selectedDeviceId]
  );

  const stop = useCallback(() => {
    attemptRef.current += 1;
    startingRef.current = false;
    setConnecting(false);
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
        // Смена входа обрывает текущую запись
        setIsRecording(false);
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
    inputLabel,
    inputProcessed,
    start,
    stop,
    switchDevice,
    startRecording,
    stopRecording,
  };
}
