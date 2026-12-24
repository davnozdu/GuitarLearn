import React, { useMemo, useState } from 'react';
import { CircleDot, Square, CheckCircle2 } from 'lucide-react';
import type { UserSettings } from '../../../shared/types';
import { pickBestPositionForMidi } from '../audio/musicTheory';
import type { PitchFrame } from '../audio/pitchEngine';
import { SCALE_OVERLAYS } from '../data/curriculum';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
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

  const selectedScale = useMemo(
    () => SCALE_OVERLAYS.find((s) => s.id === scaleId) ?? SCALE_OVERLAYS[0],
    [scaleId]
  );

  const preset = INSTRUMENT_PRESETS[settings.guitarType];

  const detectedPosition = useMemo(() => {
    if (frame.midi === null) return null;
    return pickBestPositionForMidi(
      frame.midi,
      null,
      preset.fretCount,
      preset.tuningOffset
    );
  }, [frame.midi, preset.fretCount, preset.tuningOffset]);

  const handleToggleRecord = async () => {
    setSavedNotice(null);
    if (!connected) {
      onConnect();
      return;
    }

    if (!isRecording) {
      onStartRecording();
    } else {
      const rec = await onStopRecording();
      if (rec) {
        await api.uploadRecording({
          blob: rec.blob,
          lessonId: 'freeplay',
          lessonTitle: noteTitle.trim() || `Свободная игра (${selectedScale.name})`,
          durationSec: rec.durationSec,
          bpm: settings.defaultBpm,
          notes: noteTitle.trim(),
        });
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

      <Fretboard
        fretCount={preset.fretCount}
        detectedPosition={detectedPosition}
        detectedNoteName={frame.noteName}
        isBuzzing={frame.buzzing}
        signalRms={frame.rms}
        leftHanded={settings.leftHanded}
        showNoteNames={settings.showNoteNames}
        scalePitchClasses={selectedScale.pitchClasses}
        scaleRoot={selectedScale.root}
        previewVolume={settings.referenceVolume}
        synthTimbre={preset.synthTimbre}
        semitoneOffset={preset.tuningOffset}
      />
    </div>
  );
};
