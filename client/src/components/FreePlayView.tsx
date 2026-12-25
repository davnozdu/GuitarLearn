import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleDot,
  Square,
  CheckCircle2,
  Activity,
  Repeat,
  Play,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { UserSettings } from '../../../shared/types';
import { pickBestPositionForMidi } from '../audio/musicTheory';
import type { PitchFrame } from '../audio/pitchEngine';
import { SCALE_OVERLAYS } from '../data/curriculum';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import { getEffectiveTuning } from '../audio/effectiveTuning';
import { GrooveBackingPlayer } from '../audio/drumGrooves';
import { LooperPlayer } from '../audio/looperEngine';
import { Fretboard } from './Fretboard';
import { api } from '../api/client';

interface FreePlayViewProps {
  frame: PitchFrame;
  connected: boolean;
  isRecording: boolean;
  settings: UserSettings;
  onConnect: () => void;
  onStartRecording: () => void;
  onStopRecording: () => Promise<{ blob: Blob; durationSec: number } | null>;
  onRecordingSaved: () => void;
}

export const FreePlayView: React.FC<FreePlayViewProps> = ({
  frame,
  connected,
  isRecording,
  settings,
  onConnect,
  onStartRecording,
  onStopRecording,
  onRecordingSaved,
}) => {
  const [scaleId, setScaleId] = useState('a-minor-pent');
  const [noteTitle, setNoteTitle] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Looper Pedal State (Jam over your own 2-bar or 4-bar chord loop!)
  const [loopBars, setLoopBars] = useState<2 | 4>(2);
  const [loopBpm, setLoopBpm] = useState(84);
  const [loopState, setLoopState] = useState<'idle' | 'countin' | 'recording' | 'playing' | 'stopped'>('idle');
  const [loopCountIn, setLoopCountIn] = useState(0);
  const [loopDurationSec, setLoopDurationSec] = useState(0);
  const [loopVolume, setLoopVolume] = useState(0.75);
  const looperRef = useRef<LooperPlayer | null>(null);
  const loopGrooveRef = useRef<GrooveBackingPlayer | null>(null);
  const loopTimersRef = useRef<number[]>([]);

  useEffect(() => {
    looperRef.current = new LooperPlayer();
    return () => {
      loopTimersRef.current.forEach((t) => window.clearTimeout(t));
      loopGrooveRef.current?.dispose();
      looperRef.current?.dispose();
    };
  }, []);

  const [recordError, setRecordError] = useState<string | null>(null);
  const loopRecordingRef = useRef(false);
  const loopRunRef = useRef(0);
  const stopRecordingRef = useRef(onStopRecording);
  stopRecordingRef.current = onStopRecording;
  const isRecordingRef = useRef(isRecording);
  isRecordingRef.current = isRecording;

  // Уход с экрана посреди записи не должен оставлять её включённой
  useEffect(
    () => () => {
      loopRunRef.current += 1;
      if (isRecordingRef.current || loopRecordingRef.current) void stopRecordingRef.current();
    },
    []
  );

  const clearLoopTimers = () => {
    loopRunRef.current += 1;
    loopTimersRef.current.forEach((t) => window.clearTimeout(t));
    loopTimersRef.current = [];
  };

  const handleStartLooperRecord = () => {
    if (!connected) {
      onConnect();
      return;
    }
    if (isRecording) {
      setRecordError('Сначала остановите запись дубля: лупер использует тот же рекордер.');
      return;
    }
    setRecordError(null);
    clearLoopTimers();
    const run = loopRunRef.current;
    looperRef.current?.stop();
    loopGrooveRef.current?.stop();

    const beatMs = (60 / Math.max(40, loopBpm)) * 1000;
    const totalRecordMs = beatMs * 4 * loopBars;

    // Start subtle drum click during count-in + recording
    loopGrooveRef.current = new GrooveBackingPlayer({
      bpm: loopBpm,
      pattern: 'shaker',
      volume: settings.metronomeVolume * 0.7,
    });
    loopGrooveRef.current.start();

    setLoopState('countin');
    setLoopCountIn(4);

    for (let i = 1; i <= 3; i++) {
      loopTimersRef.current.push(
        window.setTimeout(() => setLoopCountIn(4 - i), Math.round(beatMs * i))
      );
    }

    // Begin actual MediaRecorder capture on beat 1 after 4-beat count-in
    loopTimersRef.current.push(
      window.setTimeout(() => {
        setLoopCountIn(0);
        setLoopState('recording');
        try {
          onStartRecording();
          loopRecordingRef.current = true;
        } catch {
          setLoopState('idle');
          loopGrooveRef.current?.stop();
          return;
        }

        // Stop recording cleanly after exact N bars & immediately start looping!
        loopTimersRef.current.push(
          window.setTimeout(async () => {
            loopGrooveRef.current?.stop();
            loopRecordingRef.current = false;
            const rec = await stopRecordingRef.current();
            if (run !== loopRunRef.current) return;
            if (rec && looperRef.current) {
              try {
                const dur = await looperRef.current.loadFromBlob(
                  rec.blob,
                  totalRecordMs / 1000
                );
                if (run !== loopRunRef.current) return;
                looperRef.current.setVolume(loopVolume);
                looperRef.current.play();
                setLoopDurationSec(dur);
                setLoopState('playing');
              } catch {
                setLoopState('idle');
              }
            } else {
              setLoopState('idle');
            }
          }, Math.round(totalRecordMs))
        );
      }, Math.round(beatMs * 4))
    );
  };

  const handleToggleLoopPlay = () => {
    if (!looperRef.current?.hasLoop()) return;
    if (loopState === 'playing') {
      looperRef.current.stop();
      setLoopState('stopped');
    } else {
      looperRef.current.setVolume(loopVolume);
      looperRef.current.play();
      setLoopState('playing');
    }
  };

  const handleClearLoop = () => {
    clearLoopTimers();
    if (loopRecordingRef.current) {
      loopRecordingRef.current = false;
      void stopRecordingRef.current();
    }
    loopGrooveRef.current?.stop();
    looperRef.current?.clear();
    setLoopDurationSec(0);
    setLoopState('idle');
  };

  const selectedScale = useMemo(
    () => SCALE_OVERLAYS.find((s) => s.id === scaleId) ?? SCALE_OVERLAYS[0],
    [scaleId]
  );

  const preset = INSTRUMENT_PRESETS[settings.guitarType];
  const tuning = getEffectiveTuning(settings);

  const detectedPosition = useMemo(() => {
    if (frame.midi === null) return null;
    return pickBestPositionForMidi(
      frame.midi,
      null,
      preset.fretCount,
      tuning
    );
  }, [frame.midi, preset.fretCount, tuning]);

  const wavePoints = useMemo(() => {
    const samples = frame.waveform;
    if (!samples || samples.length === 0) return '0,32 480,32';
    const w = 480;
    const mid = 32;
    return samples
      .map((v, i) => {
        const x = ((i / Math.max(1, samples.length - 1)) * w).toFixed(1);
        const y = (mid - v * 26).toFixed(1);
        return `${x},${y}`;
      })
      .join(' ');
  }, [frame.waveform]);

  const handleToggleRecord = async () => {
    setSavedNotice(null);
    setRecordError(null);
    if (loopState === 'countin' || loopState === 'recording') {
      setRecordError('Лупер сейчас записывает петлю. Дождитесь конца или очистите её.');
      return;
    }
    if (!connected) {
      onConnect();
      return;
    }

    if (!isRecording) {
      onStartRecording();
    } else {
      const rec = await onStopRecording();
      if (rec) {
        try {
          await api.uploadRecording({
          blob: rec.blob,
          lessonId: 'freeplay',
          lessonTitle: noteTitle.trim() || `Свободная игра (${selectedScale.name})`,
          durationSec: rec.durationSec,
          bpm: settings.defaultBpm,
          notes: noteTitle.trim(),
        });
        } catch (err) {
          setRecordError(err instanceof Error ? err.message : 'Не удалось сохранить запись.');
          return;
        }
        setNoteTitle('');
        setSavedNotice('Запись сохранена на сервере! Послушать можно во вкладке «Прогресс».');
        onRecordingSaved();
      }
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">Свободная игра и разбор гамм</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Играйте любую ноту — гриф мгновенно подсветит её, покажет высоту, чистоту и вибрацию струны.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={scaleId}
            onChange={(e) => setScaleId(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 focus:border-emerald-500 focus:outline-none"
          >
            {SCALE_OVERLAYS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
            placeholder="Название записи (опц.)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none w-44"
          />

          <button
            onClick={handleToggleRecord}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer ${
              isRecording
                ? 'bg-rose-500 text-white animate-pulse'
                : 'bg-rose-500/20 border border-rose-500/40 text-rose-200 hover:bg-rose-500/30'
            }`}
          >
            {isRecording ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                Остановить и сохранить
              </>
            ) : (
              <>
                <CircleDot className="w-3.5 h-3.5" />
                Записать дубль
              </>
            )}
          </button>
        </div>
      </div>

      {recordError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {recordError}
        </div>
      )}

      {savedNotice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          {savedNotice}
        </div>
      )}

      {/* Big live telemetry readout */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-center">
          <div className="text-xs text-slate-400">Распознанная нота</div>
          <div className="mt-1 text-3xl font-black text-white">
            {frame.noteName ?? '—'}
          </div>
          <div className="text-xs text-sky-400">{frame.ruNoteName ?? 'Тишина'}</div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-center">
          <div className="text-xs text-slate-400">Частота</div>
          <div className="mt-1 text-2xl font-bold font-mono text-slate-100">
            {frame.frequency ? `${frame.frequency.toFixed(1)} Гц` : '—'}
          </div>
          <div className="text-xs text-slate-500">
            {detectedPosition
              ? `Струна ${detectedPosition.string}, лад ${detectedPosition.fret}`
              : 'Сыграйте струну'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-center">
          <div className="text-xs text-slate-400">Точность строя</div>
          <div
            className={`mt-1 text-2xl font-bold font-mono ${
              !frame.noteName
                ? 'text-slate-500'
                : Math.abs(frame.cents) <= 10
                  ? 'text-emerald-400'
                  : Math.abs(frame.cents) <= 25
                    ? 'text-amber-300'
                    : 'text-rose-400'
            }`}
          >
            {frame.noteName
              ? `${frame.cents > 0 ? `+${frame.cents}` : frame.cents} c`
              : '—'}
          </div>
          <div className="text-xs text-slate-500">
            {!frame.noteName
              ? '—'
              : Math.abs(frame.cents) <= 10
                ? 'Чисто'
                : frame.cents < 0
                  ? 'Чуть ниже'
                  : 'Чуть выше'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-center">
          <div className="text-xs text-slate-400">Чистота сигнала</div>
          <div
            className={`mt-1 text-2xl font-bold font-mono ${
              !frame.active
                ? 'text-slate-500'
                : frame.buzzing
                  ? 'text-amber-400'
                  : 'text-emerald-400'
            }`}
          >
            {frame.active ? `${Math.round(frame.clarity * 100)}%` : '—'}
          </div>
          <div className="text-xs text-slate-500">
            {!frame.active
              ? 'Нет сигнала'
              : frame.buzzing
                ? 'Возможен дребезг'
                : 'Ровное звучание'}
          </div>
        </div>
      </div>

      {/* Interactive Looper Pedal (Jam & solo over your own rhythm loop!) */}
      <div className="rounded-2xl border border-purple-500/30 bg-gradient-to-r from-purple-950/40 via-slate-900/80 to-slate-900/75 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-xl shrink-0 ${
              loopState === 'recording'
                ? 'bg-rose-500 text-white animate-pulse'
                : loopState === 'playing'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-purple-500/20 text-purple-300'
            }`}
          >
            <Repeat className={`w-5 h-5 ${loopState === 'playing' ? 'animate-spin' : ''}`} />
          </div>
          <div>
            <div className="text-sm font-bold text-white flex items-center gap-2">
              Лупер-педаль (играй соло поверх своего ритма!)
              {loopState === 'countin' && (
                <span className="rounded-md bg-amber-400 px-2 py-0.5 text-xs font-black text-slate-950">
                  Приготовься: {loopCountIn}...
                </span>
              )}
              {loopState === 'recording' && (
                <span className="rounded-md bg-rose-500 px-2 py-0.5 text-xs font-black text-white animate-pulse">
                  ● ЗАПИСЬ ЛУПА
                </span>
              )}
              {loopState === 'playing' && (
                <span className="rounded-md bg-emerald-500/25 border border-emerald-400/40 px-2 py-0.5 text-xs font-bold text-emerald-300">
                  КРУТИТСЯ ({loopDurationSec.toFixed(1)}с) — импровизируй по гамме!
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Запиши {loopBars} такта аккордов под шейкер — они зациклятся, а ты играй мелодию по подсвеченным точкам гаммы ниже!
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={loopBars}
            onChange={(e) => setLoopBars(Number(e.target.value) as 2 | 4)}
            disabled={loopState === 'countin' || loopState === 'recording'}
            className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200 font-semibold"
          >
            <option value={2}>2 такта</option>
            <option value={4}>4 такта</option>
          </select>

          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-300">
            <span>BPM:</span>
            <input
              type="number"
              min={50}
              max={140}
              value={loopBpm}
              disabled={loopState === 'countin' || loopState === 'recording'}
              onChange={(e) => setLoopBpm(Number(e.target.value))}
              className="w-12 bg-transparent font-bold text-white focus:outline-none"
            />
          </div>

          {loopState !== 'countin' && loopState !== 'recording' && (
            <button
              onClick={handleStartLooperRecord}
              className="inline-flex items-center gap-1.5 rounded-xl bg-purple-500 px-3.5 py-2 font-black text-slate-950 hover:bg-purple-400 cursor-pointer"
            >
              <CircleDot className="w-3.5 h-3.5" />
              Записать луп
            </button>
          )}

          {(loopState === 'playing' || loopState === 'stopped') && (
            <>
              <button
                onClick={handleToggleLoopPlay}
                className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 font-bold text-emerald-200 cursor-pointer"
              >
                {loopState === 'playing' ? (
                  <>
                    <Square className="w-3 h-3 fill-current" /> Пауза
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3 fill-current" /> Крутить
                  </>
                )}
              </button>
              <label className="inline-flex items-center gap-1 text-slate-300">
                <Volume2 className="w-3.5 h-3.5 text-sky-400" />
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={loopVolume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setLoopVolume(v);
                    looperRef.current?.setVolume(v);
                  }}
                  className="w-16 accent-purple-400"
                />
              </label>
              <button
                onClick={handleClearLoop}
                className="rounded-xl border border-slate-800 p-2 text-slate-400 hover:text-rose-400 cursor-pointer"
                title="Очистить луп"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live Guitar Waveform Oscilloscope */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/85 px-4 py-3 flex items-center gap-4">
        <div className="shrink-0">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            Осциллограф
          </div>
          <div className="text-[10px] text-slate-500">
            {frame.active ? (frame.buzzing ? 'Неровный сигнал' : 'Чистая волна') : 'Ожидание звука'}
          </div>
        </div>
        <svg viewBox="0 0 480 64" className="w-full min-w-0 h-14 overflow-visible">
          <line x1={0} y1={32} x2={480} y2={32} stroke="rgba(148,163,184,0.18)" strokeWidth={1} />
          <polyline
            fill="none"
            stroke={
              !connected
                ? '#475569'
                : frame.buzzing
                  ? '#fbbf24'
                  : frame.active
                    ? '#34d399'
                    : '#38bdf8'
            }
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={wavePoints}
          />
        </svg>
      </div>

      <Fretboard
        fretCount={preset.fretCount}
        detectedPosition={detectedPosition}
        detectedNoteName={frame.noteName}
        isBuzzing={frame.buzzing}
        signalRms={frame.rms}
        leftHanded={settings.leftHanded}
        showNoteNames={settings.showNoteNames}
        showAllNotes={settings.showFretboardNotes}
        scalePitchClasses={selectedScale.pitchClasses}
        scaleRoot={selectedScale.root}
        previewVolume={settings.referenceVolume}
        synthTimbre={preset.synthTimbre}
        semitoneOffset={tuning}
      />
    </div>
  );
};
