import React, { useMemo, useState } from 'react';
import {
  Mic,
  MicOff,
  AlertTriangle,
  SlidersHorizontal,
  Headphones,
  Flame,
  Gauge,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Music2,
} from 'lucide-react';
import type {
  AmpTone,
  GuitarType,
  InputChannelMode,
  TuningPresetId,
  UserSettings,
} from '../../../shared/types';
import type { AudioDeviceOption, PitchFrame } from '../audio/pitchEngine';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import { TUNING_PRESETS } from '../audio/musicTheory';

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
  /** Калибровка есть именно для этого устройства, входа и гитары */
  calibrated?: boolean;
  onOpenCalibration?: () => void;
  /** Slim single-row mode for non-playing tabs (Songs, Progress, Settings) */
  compact?: boolean;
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
  calibrated = false,
  onOpenCalibration,
  compact = false,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const levelPct = Math.min(100, Math.round(frame.rms * 450));
  const gatePct = Math.min(100, Math.round(settings.noiseGate * 450));

  const wavePoints = useMemo(() => {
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

  // Slim uncluttered bar on library/progress/settings screens
  if (compact) {
    return (
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-400 font-medium hidden sm:inline">Инструмент:</span>
          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-0.5">
            {(['classical', 'acoustic', 'guitalele', 'electric'] as GuitarType[]).map((gt) => (
              <button
                key={gt}
                onClick={() => onSelectGuitarType(gt)}
                className={`rounded-lg px-2.5 py-1 font-semibold transition cursor-pointer ${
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
        </div>

        <div className="flex items-center gap-2">
          {onOpenTuneWizard && (
            <button
              onClick={onOpenTuneWizard}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 font-semibold transition cursor-pointer border ${
                isGuitarTuned
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                  : 'border-sky-500/35 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20'
              }`}
            >
              {isGuitarTuned ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  Строй ОК
                </>
              ) : (
                <>
                  <Gauge className="w-3.5 h-3.5 text-sky-300" />
                  Тюнер
                </>
              )}
            </button>
          )}

          <button
            onClick={connected ? onDisconnect : onConnect}
            disabled={connecting}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-semibold transition cursor-pointer ${
              connected
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700'
            }`}
          >
            {connected ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            {connected ? 'Микрофон ВКЛ' : 'Включить микрофон'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-slate-900/80 p-3 backdrop-blur-md space-y-2.5">
      {/* Primary clean single bar */}
      <div className="flex flex-wrap items-center gap-2.5 justify-between">
        {/* Left: Mic + Instrument Preset + Quick Tune */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={connected ? onDisconnect : onConnect}
            disabled={connecting}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-bold transition cursor-pointer ${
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
                  ? 'Гитара ВКЛ'
                  : 'Микрофон ВКЛ'
                : settings.guitarType === 'electric'
                  ? 'Подключить гитару'
                  : 'Включить микрофон'}
          </button>

          {/* 1-Click Guitar Mode Auto-Switcher */}
          <div
            className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-xs"
            title="Автоматически переключает строй, пресет входа, число ладов, тембр и подсказки"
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

          {onOpenTuneWizard && (
            <button
              onClick={onOpenTuneWizard}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition cursor-pointer border ${
                isGuitarTuned
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                  : 'border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
              }`}
              title="Пошаговая настройка всех 6 струн"
            >
              {isGuitarTuned ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="hidden sm:inline">Строй ОК</span>
                </>
              ) : (
                <>
                  <Gauge className="w-3.5 h-3.5 text-sky-300" />
                  <span>Настроить</span>
                </>
              )}
            </button>
          )}

          {/* 1-Click Toggle: Overlay all note names directly on the guitar fretboard */}
          <button
            onClick={() =>
              onUpdateSettings({ showFretboardNotes: !settings.showFretboardNotes })
            }
            className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition cursor-pointer border ${
              settings.showFretboardNotes
                ? 'border-purple-400/50 bg-purple-500/20 text-purple-200'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
            }`}
            title="Показать или скрыть карту расположения всех нот прямо на грифе гитары"
          >
            <Music2 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Ноты на грифе</span>
            <span className="xl:hidden">Ноты</span>
          </button>

          {/* Active Capo / Alt Tuning Badge */}
          {(settings.capoFret > 0 || settings.tuningPreset !== 'standard') && (
            <button
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-400/45 bg-amber-500/15 px-2.5 py-2 text-[11px] font-bold text-amber-200 cursor-pointer"
              title="Нажмите, чтобы изменить каподастр или строй"
            >
              {settings.tuningPreset !== 'standard' && (
                <span>{TUNING_PRESETS[settings.tuningPreset].shortLabel}</span>
              )}
              {settings.capoFret > 0 && <span>Капо {settings.capoFret}</span>}
            </button>
          )}
        </div>

        {/* Right: Live Note + Mini Oscilloscope + VU + Expandable Audio Input Drawer */}
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {/* Live detected note readout */}
          <div className="flex items-center gap-2 rounded-xl bg-slate-950/85 border border-slate-800 px-3 py-1.5 min-w-[132px]">
            <span
              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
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
                <span className="text-sm font-black text-white">{frame.noteName}</span>
                <span className="text-[11px] text-slate-400">({frame.ruNoteName})</span>
                <span
                  className={`text-[11px] font-mono font-bold ${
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
                  ? 'Выключен'
                  : frame.buzzing
                    ? 'Дребезг'
                    : 'Играйте...'}
              </span>
            )}
          </div>

          {/* Live mini oscilloscope + compact VU bar */}
          <div className="hidden sm:flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/85 px-2 py-1">
            <svg
              viewBox="0 0 96 24"
              className="w-16 h-5 overflow-visible"
              aria-label="Живая волна сигнала"
            >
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
            <div className="relative h-2 w-16 overflow-hidden rounded-full bg-slate-800">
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

          {/* Expandable Audio Input / USB / Gain Drawer toggle */}
          <button
            onClick={() => setDrawerOpen((o) => !o)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
              drawerOpen
                ? 'border-sky-500/45 bg-sky-500/15 text-sky-200'
                : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
            }`}
            title="Выбор микрофона, канала USB-карты, проверка шумодава и усиление"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Вход</span>
            {drawerOpen ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Expandable Audio Hardware Drawer (keeps main bar spotless!) */}
      {drawerOpen && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            {devices.length > 0 && (
              <label className="flex items-center gap-2 text-slate-400">
                <span>Устройство:</span>
                <select
                  value={selectedDeviceId}
                  onChange={(e) => onSelectDevice(e.target.value)}
                  className="max-w-[220px] truncate rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">По умолчанию</option>
                  {devices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex items-center gap-1.5 text-slate-400">
              <span>Канал USB:</span>
              <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-0.5">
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
                    className={`rounded-md px-2 py-0.5 transition cursor-pointer ${
                      settings.inputChannel === mode
                        ? 'bg-sky-500/25 text-sky-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Capo (0..7) & Alternative Tuning selector */}
            <label className="flex items-center gap-1.5 text-slate-300">
              <span>Каподастр:</span>
              <select
                value={settings.capoFret || 0}
                onChange={(e) =>
                  onUpdateSettings({ capoFret: Number(e.target.value) })
                }
                className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-white font-semibold"
              >
                <option value={0}>Без капо</option>
                {[1, 2, 3, 4, 5, 6, 7].map((f) => (
                  <option key={f} value={f}>
                    {f}-й лад (+{f})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-300">
              <span>Строй:</span>
              <select
                value={settings.tuningPreset || 'standard'}
                onChange={(e) =>
                  onUpdateSettings({
                    tuningPreset: e.target.value as TuningPresetId,
                  })
                }
                className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-white font-semibold"
              >
                {(Object.keys(TUNING_PRESETS) as TuningPresetId[]).map((id) => (
                  <option key={id} value={id}>
                    {TUNING_PRESETS[id].shortLabel}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-300">
              <span>Усиление:</span>
              <input
                type="range"
                min={0.5}
                max={4}
                step={0.1}
                value={settings.inputGain}
                onChange={(e) =>
                  onUpdateSettings({ inputGain: Number(e.target.value) })
                }
                className="w-20 accent-emerald-400"
              />
              <span className="font-mono font-bold text-white w-8">
                {settings.inputGain.toFixed(1)}x
              </span>
            </label>

            {onOpenCalibration && (
              <button
                onClick={onOpenCalibration}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-semibold text-sky-200 hover:bg-sky-500/20 cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                {calibrated ? 'Микрофон откалиброван ✓' : 'Калибровка микрофона'}
              </button>
            )}

            {connected && rawAudioVerified !== null && (
              <span
                className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold border ${
                  rawAudioVerified
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                }`}
              >
                {rawAudioVerified ? 'Шумодав браузера: ВЫКЛ ✓' : 'Шумодав ОС активен!'}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Electric Guitar Headphone Mini-Amp Strip (only in Electric mode) */}
      {settings.guitarType === 'electric' && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() =>
                onUpdateSettings({ monitorEnabled: !settings.monitorEnabled })
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition cursor-pointer ${
                settings.monitorEnabled
                  ? 'bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20'
                  : 'bg-slate-950 text-amber-200 border border-amber-500/30 hover:bg-slate-900'
              }`}
              title="Включайте только в наушниках при подключении кабелем"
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

          <span className="text-[11px] text-amber-200/80 hidden sm:inline">
            Режим электрогитары • усиление {settings.inputGain.toFixed(1)}x
          </span>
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
