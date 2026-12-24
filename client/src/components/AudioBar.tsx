import React from 'react';
import { Mic, MicOff, AlertTriangle, SlidersHorizontal } from 'lucide-react';
import type { InputChannelMode, UserSettings } from '../../../shared/types';
import type { AudioDeviceOption, PitchFrame } from '../audio/pitchEngine';

interface AudioBarProps {
  connected: boolean;
  connecting: boolean;
  error: string | null;
  devices: AudioDeviceOption[];
  selectedDeviceId: string;
  frame: PitchFrame;
  settings: UserSettings;
  onConnect: () => void;
  onDisconnect: () => void;
  onSelectDevice: (deviceId: string) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
}

export const AudioBar: React.FC<AudioBarProps> = ({
  connected,
  connecting,
  error,
  devices,
  selectedDeviceId,
  frame,
  settings,
  onConnect,
  onDisconnect,
  onSelectDevice,
  onUpdateSettings,
}) => {
  // Visual level 0..100%
  const levelPct = Math.min(100, Math.round(frame.rms * 450));
  const gatePct = Math.min(100, Math.round(settings.noiseGate * 450));

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-slate-900/80 p-3 backdrop-blur-md">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        {/* Connect / Disconnect button */}
        <div className="flex items-center gap-3">
          <button
            onClick={connected ? onDisconnect : onConnect}
            disabled={connecting}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition cursor-pointer ${
              connected
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30'
                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/20'
            }`}
          >
            {connected ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            {connecting
              ? 'Подключение...'
              : connected
                ? 'Микрофон активен'
                : 'Включить микрофон / USB'}
          </button>

          {/* Live detected note readout */}
          <div className="flex items-center gap-2 rounded-xl bg-slate-950/80 border border-slate-800 px-3 py-1.5 min-w-[148px]">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                !connected
                  ? 'bg-slate-600'
                  : frame.noteName
                    ? frame.buzzing
                      ? 'bg-amber-400 animate-pulse'
                      : 'bg-emerald-400 animate-pulse'
                    : 'bg-sky-500/60'
              }`}
            />
            {frame.noteName ? (
              <div className="flex items-baseline gap-1.5">
                <span className="text-base font-bold text-white">{frame.noteName}</span>
                <span className="text-xs text-slate-400">({frame.ruNoteName})</span>
                <span
                  className={`text-xs font-mono ${
                    Math.abs(frame.cents) <= 10
                      ? 'text-emerald-400'
                      : Math.abs(frame.cents) <= 25
                        ? 'text-amber-300'
                        : 'text-rose-400'
                  }`}
                >
                  {frame.cents > 0 ? `+${frame.cents}` : frame.cents}c
                </span>
              </div>
            ) : (
              <span className="text-xs text-slate-400">
                {!connected
                  ? 'Не подключено'
                  : frame.buzzing
                    ? 'Дребезг / слабо'
                    : 'Сыграйте ноту...'}
              </span>
            )}
          </div>
        </div>

        {/* VU meter + Device + Channel selector */}
        <div className="flex flex-wrap items-center gap-3 flex-1 justify-end">
          {/* VU Meter with noise-gate marker */}
          <div className="flex items-center gap-2 min-w-[140px]">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <div className="relative h-2.5 w-28 sm:w-36 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-75 ${
                  frame.rms >= settings.noiseGate ? 'bg-emerald-400' : 'bg-slate-500'
                }`}
                style={{ width: `${levelPct}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-amber-400"
                style={{ left: `${gatePct}%` }}
                title="Порог чувствительности (Noise Gate)"
              />
            </div>
          </div>

          {/* Audio input selector */}
          {devices.length > 0 && (
            <select
              value={selectedDeviceId}
              onChange={(e) => onSelectDevice(e.target.value)}
              className="max-w-[200px] truncate rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              aria-label="Выбор микрофона или USB-интерфейса"
            >
              <option value="">По умолчанию</option>
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          )}

          {/* USB L/R/Mix channel selector */}
          <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-xs">
            {(
              [
                ['mix', 'L+R'],
                ['left', 'Вх.1 (L)'],
                ['right', 'Вх.2 (R)'],
              ] as [InputChannelMode, string][]
            ).map(([mode, label]) => (
              <button
                key={mode}
                onClick={() => onUpdateSettings({ inputChannel: mode })}
                className={`rounded-md px-2 py-1 transition cursor-pointer ${
                  settings.inputChannel === mode
                    ? 'bg-sky-500/25 text-sky-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Канал USB-аудиоинтерфейса"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
          <div>
            <p>{error}</p>
            {!window.isSecureContext && (
              <a
                href="/setup-mobile"
                className="mt-1 inline-block font-semibold text-sky-300 underline"
              >
                Открыть инструкцию по установке локального HTTPS-сертификата →
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
