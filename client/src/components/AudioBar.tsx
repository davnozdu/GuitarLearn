import React from 'react';
import {
  Mic,
  MicOff,
  AlertTriangle,
  SlidersHorizontal,
  Headphones,
  Flame,
  Gauge,
  CheckCircle2,
} from 'lucide-react';
import type {
  AmpTone,
  GuitarType,
  InputChannelMode,
  UserSettings,
} from '../../../shared/types';
import type { AudioDeviceOption, PitchFrame } from '../audio/pitchEngine';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';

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
  onSelectGuitarType: (guitarType: GuitarType) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  isGuitarTuned?: boolean;
  rawAudioVerified?: boolean | null;
  onOpenTuneWizard?: () => void;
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
  onSelectGuitarType,
  onUpdateSettings,
  isGuitarTuned = false,
  rawAudioVerified = null,
  onOpenTuneWizard,
}) => {
  const levelPct = Math.min(100, Math.round(frame.rms * 450));
  const gatePct = Math.min(100, Math.round(settings.noiseGate * 450));

  const wavePoints = React.useMemo(() => {
    const samples = frame.waveform;
    if (!samples || samples.length === 0) return '0,12 96,12';
    const w = 96;
    const mid = 12;
    return samples
      .map((v, i) => {
        const x = ((i / Math.max(1, samples.length - 1)) * w).toFixed(1);
        const y = (mid - v * 10).toFixed(1);
        return `${x},${y}`;
      })
      .join(' ');
  }, [frame.waveform]);

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-slate-900/80 p-3 backdrop-blur-md space-y-2.5">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        {/* Connect / Disconnect + Live note readout */}
        <div className="flex flex-wrap items-center gap-2.5">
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
                ? settings.guitarType === 'electric'
                  ? 'Гитара подключена'
                  : 'Микрофон активен'
                : settings.guitarType === 'electric'
                  ? 'Подключить электрогитару'
                  : 'Включить микрофон'}
          </button>

          {/* 1-Click Guitar Mode Auto-Switcher */}
          <div
            className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-xs"
            title="Автоматически переключает строй, пресет микрофона/USB, число ладов, тембр и подсказки"
          >
            {(['classical', 'acoustic', 'guitalele', 'electric'] as GuitarType[]).map((gt) => (
              <button
                key={gt}
                onClick={() => onSelectGuitarType(gt)}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition cursor-pointer ${
                  settings.guitarType === gt
                    ? gt === 'electric'
                      ? 'bg-amber-500/25 text-amber-300'
                      : gt === 'guitalele'
                        ? 'bg-cyan-500/25 text-cyan-200'
                        : 'bg-emerald-500/25 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {INSTRUMENT_PRESETS[gt].shortLabel}
              </button>
            ))}
          </div>

          {/* 1-Click Pre-Practice Tuning Wizard button */}
          {onOpenTuneWizard && (
            <button
              onClick={onOpenTuneWizard}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition cursor-pointer border ${
                isGuitarTuned
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                  : 'border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
              }`}
              title="Пошаговая проверка и настройка всех 6 струн перед занятием"
            >
              {isGuitarTuned ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  Строй ОК
                </>
              ) : (
                <>
                  <Gauge className="w-3.5 h-3.5 text-sky-300" />
                  Настроить струны
                </>
              )}
            </button>
          )}

          {/* Live detected note readout */}
          <div className="flex items-center gap-2 rounded-xl bg-slate-950/80 border border-slate-800 px-3 py-1.5 min-w-[144px]">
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
        <div className="flex flex-wrap items-center gap-2.5 flex-1 justify-end">
          {/* VU Meter with noise-gate marker */}
          <div className="flex items-center gap-2">
            {connected && rawAudioVerified !== null && (
              <span
                className={`hidden md:inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold border ${
                  rawAudioVerified
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                }`}
                title={
                  rawAudioVerified
                    ? 'Браузерное шумоподавление и AGC отключены — чистый сырой звук гитары!'
                    : 'Внимание: браузер/ОС оставили шумодав включённым — отключите «Изоляцию голоса» в системном меню микрофона.'
                }
              >
                {rawAudioVerified ? 'Шумодав: ВЫКЛ ✓' : 'Шумодав ОС активен!'}
              </span>
            )}
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            {/* Live mini oscilloscope waveform */}
            <div
              className="hidden sm:flex items-center rounded-lg border border-slate-800 bg-slate-950/90 px-1.5 py-0.5"
              title="Живая звуковая волна гитары (осциллограф)"
            >
              <svg viewBox="0 0 96 24" className="w-20 h-5 overflow-visible">
                <line
                  x1={0}
                  y1={12}
                  x2={96}
                  y2={12}
                  stroke="rgba(100,116,139,0.25)"
                  strokeWidth={0.8}
                />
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
                  strokeWidth={1.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={wavePoints}
                />
              </svg>
            </div>
            <div className="relative h-2.5 w-20 sm:w-28 overflow-hidden rounded-full bg-slate-800">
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

          {devices.length > 0 && (
            <select
              value={selectedDeviceId}
              onChange={(e) => onSelectDevice(e.target.value)}
              className="max-w-[185px] truncate rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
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

      {/* Electric Guitar Headphone Mini-Amp & Gain Strip (appears automatically in Electric mode!) */}
      {settings.guitarType === 'electric' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() =>
                onUpdateSettings({ monitorEnabled: !settings.monitorEnabled })
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition cursor-pointer ${
                settings.monitorEnabled
                  ? 'bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20'
                  : 'bg-slate-950 text-amber-200 border border-amber-500/30 hover:bg-slate-900'
              }`}
              title="Включайте только в наушниках при подключении кабелем, чтобы избежать обратной связи"
            >
              <Headphones className="w-3.5 h-3.5" />
              {settings.monitorEnabled
                ? 'Мониторинг в наушники: ВКЛ'
                : 'Слышать электрогитару в наушниках'}
            </button>

            {settings.monitorEnabled && (
              <div className="inline-flex rounded-lg border border-amber-500/30 bg-slate-950 p-0.5">
                {(
                  [
                    ['clean', 'Clean'],
                    ['crunch', 'Crunch'],
                  ] as [AmpTone, string][]
                ).map(([tone, label]) => (
                  <button
                    key={tone}
                    onClick={() => onUpdateSettings({ ampTone: tone })}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                      settings.ampTone === tone
                        ? 'bg-amber-400/25 text-amber-200'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tone === 'crunch' && <Flame className="w-3 h-3" />}
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 text-amber-100/90">
            <label className="flex items-center gap-1.5">
              <span>Усиление (Gain):</span>
              <input
                type="range"
                min={0.5}
                max={4}
                step={0.1}
                value={settings.inputGain}
                onChange={(e) =>
                  onUpdateSettings({ inputGain: Number(e.target.value) })
                }
                className="w-20 accent-amber-400"
              />
              <span className="font-mono font-bold w-8">
                {settings.inputGain.toFixed(1)}x
              </span>
            </label>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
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
