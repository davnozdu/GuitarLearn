import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Download,
  Smartphone,
  ExternalLink,
  KeyRound,
  LogOut,
  Sparkles,
  CheckCircle2,
  PlugZap,
  RefreshCw,
} from 'lucide-react';
import type {
  AiConfigPublic,
  AiProviderPreset,
  GuitarType,
  ServerInfo,
  TuningPresetId,
  UserSettings,
} from '../../../shared/types';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import { TUNING_PRESETS } from '../audio/musicTheory';
import { api } from '../api/client';

const AI_PRESETS: Record<
  AiProviderPreset,
  { label: string; baseUrl: string; model: string; needsKey: boolean }
> = {
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    needsKey: true,
  },
  ollama_cloud: {
    label: 'Ollama Cloud',
    baseUrl: 'https://ollama.com/v1',
    model: 'deepseek-v4.1-flash:1017',
    needsKey: true,
  },
  ollama_local: {
    label: 'Ollama (локально)',
    baseUrl: 'http://192.168.0.205:11434/v1',
    model: 'qwen2.5:7b',
    needsKey: false,
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    needsKey: true,
  },
  custom: {
    label: 'Другой (OpenAI API)',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'deepseek/deepseek-chat',
    needsKey: true,
  },
};

interface SettingsViewProps {
  settings: UserSettings;
  serverInfo: ServerInfo | null;
  username: string | null;
  onSelectGuitarType: (guitarType: GuitarType) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onLogout: () => void;
  micInput?: string;
  calibratedAt?: string;
  onOpenCalibration?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  serverInfo,
  username,
  onSelectGuitarType,
  onUpdateSettings,
  onLogout,
  micInput = '',
  calibratedAt,
  onOpenCalibration,
}) => {
  const activePreset = INSTRUMENT_PRESETS[settings.guitarType];
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passMsg, setPassMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [changingPass, setChangingPass] = useState(false);

  // AI / LLM config state
  const [aiCfg, setAiCfg] = useState<AiConfigPublic | null>(null);
  const [aiApiKeyInput, setAiApiKeyInput] = useState('');
  const [aiModels, setAiModels] = useState<string[]>([]);
  const [aiLoadingModels, setAiLoadingModels] = useState(false);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiMsg, setAiMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadAiModels = async (opts?: { baseUrl?: string; apiKey?: string; silent?: boolean }) => {
    setAiLoadingModels(true);
    if (!opts?.silent) setAiMsg(null);
    try {
      const res = await api.fetchAiModels({
        ...(opts?.baseUrl ? { baseUrl: opts.baseUrl } : {}),
        ...(opts?.apiKey ? { apiKey: opts.apiKey } : {}),
      });
      setAiModels(res.models);
      setAiCfg((prev) => {
        if (!prev) return prev;
        // Уже выбранную модель не подменяем: её может не быть в списке, но она работает
        if (res.models.length > 0 && !prev.model.trim()) {
          return { ...prev, model: res.models[0] };
        }
        return prev;
      });
      if (!opts?.silent) {
        setAiMsg({
          type: 'ok',
          text: `Загружено актуальных моделей: ${res.models.length}. Выберите нужную из списка!`,
        });
      }
    } catch (err) {
      if (!opts?.silent) {
        setAiMsg({
          type: 'err',
          text: err instanceof Error ? err.message : 'Не удалось загрузить список моделей',
        });
      }
    } finally {
      setAiLoadingModels(false);
    }
  };

  useEffect(() => {
    api
      .getAiConfig()
      .then((c) => {
        setAiCfg(c);
        if (c.baseUrl && (c.hasApiKey || c.provider === 'ollama_local')) {
          void loadAiModels({ baseUrl: c.baseUrl, silent: true });
        }
      })
      .catch(() => {});
  }, []);

  const handleSelectAiPreset = (provider: AiProviderPreset) => {
    const p = AI_PRESETS[provider];
    setAiModels([]);
    setAiCfg((prev) => ({
      enabled: prev?.enabled ?? true,
      provider,
      baseUrl: p.baseUrl,
      model: p.model,
      hasApiKey: prev?.hasApiKey ?? false,
      apiKeyPreview: prev?.apiKeyPreview ?? '',
      temperature: prev?.temperature ?? 0.5,
    }));
    if (provider === 'ollama_local' || aiApiKeyInput.trim() || aiCfg?.hasApiKey) {
      void loadAiModels({
        baseUrl: p.baseUrl,
        apiKey: aiApiKeyInput.trim() || undefined,
        silent: true,
      });
    }
  };

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiCfg) return;
    setAiSaving(true);
    setAiMsg(null);
    try {
      const saved = await api.saveAiConfig({
        enabled: aiCfg.enabled,
        provider: aiCfg.provider,
        baseUrl: aiCfg.baseUrl,
        model: aiCfg.model,
        temperature: aiCfg.temperature,
        ...(aiApiKeyInput.trim() ? { apiKey: aiApiKeyInput.trim() } : {}),
      });
      setAiCfg(saved);
      setAiApiKeyInput('');
      setAiMsg({ type: 'ok', text: 'Настройки ИИ-наставника сохранены на сервере.' });
    } catch (err) {
      setAiMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Ошибка сохранения',
      });
    } finally {
      setAiSaving(false);
    }
  };

  const handleTestAi = async () => {
    setAiTesting(true);
    setAiMsg(null);
    try {
      // Save unsaved edits first so test uses current inputs
      if (aiCfg) {
        const saved = await api.saveAiConfig({
          enabled: aiCfg.enabled,
          provider: aiCfg.provider,
          baseUrl: aiCfg.baseUrl,
          model: aiCfg.model,
          temperature: aiCfg.temperature,
          ...(aiApiKeyInput.trim() ? { apiKey: aiApiKeyInput.trim() } : {}),
        });
        setAiCfg(saved);
        setAiApiKeyInput('');
      }
      const res = await api.testAiConnection();
      setAiMsg({
        type: 'ok',
        text: `Подключено (${res.latencyMs} мс, ${res.model}): «${res.reply}»`,
      });
    } catch (err) {
      setAiMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось подключиться к LLM',
      });
    } finally {
      setAiTesting(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassMsg(null);
    if (newPassword.length < 6) {
      setPassMsg({ type: 'err', text: 'Новый пароль должен быть не короче 6 символов.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassMsg({ type: 'err', text: 'Новые пароли не совпадают.' });
      return;
    }
    setChangingPass(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPassMsg({
        type: 'ok',
        text: 'Пароль обновлён! Сессии на других устройствах завершены.',
      });
    } catch (err) {
      setPassMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось сменить пароль',
      });
    } finally {
      setChangingPass(false);
    }
  };
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Main trainer & audio settings */}
      <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-5">
        <div>
          <h2 className="text-xl font-bold text-white">Настройки тренажёра</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Сохраняются на сервере и автоматически синхронизируются между ПК, планшетом и телефоном.
          </p>
        </div>

        {/* Guitar type with automatic DSP & curriculum preset */}
        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-300">
            Тип гитары (автоматически подстраивает звук, гриф и уроки)
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(['classical', 'acoustic', 'guitalele', 'electric'] as GuitarType[]).map((val) => (
              <button
                key={val}
                onClick={() => onSelectGuitarType(val)}
                className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition cursor-pointer ${
                  settings.guitarType === val
                    ? val === 'electric'
                      ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                      : val === 'guitalele'
                        ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                        : 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                {INSTRUMENT_PRESETS[val].shortLabel}
              </button>
            ))}
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-300 space-y-1">
            <div className="font-semibold text-sky-300">
              Строй: {activePreset.tuningLabel}
            </div>
            <p>{activePreset.description}</p>
          </div>
        </div>

        {/* Capo & Alternative Tunings */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1.5">
            <div className="text-xs font-semibold text-slate-300">
              Каподастр (Capo 0–7 лад)
            </div>
            <select
              value={settings.capoFret || 0}
              onChange={(e) => onUpdateSettings({ capoFret: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white font-semibold"
            >
              <option value={0}>Без каподастра (0)</option>
              {[1, 2, 3, 4, 5, 6, 7].map((f) => (
                <option key={f} value={f}>
                  Каподастр на {f}-м ладу (+{f} полутонов)
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1.5">
            <div className="text-xs font-semibold text-slate-300">
              Строй гитары (тюнер, уроки и игры)
            </div>
            <select
              value={settings.tuningPreset || 'standard'}
              onChange={(e) =>
                onUpdateSettings({ tuningPreset: e.target.value as TuningPresetId })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white font-semibold"
            >
              {(Object.keys(TUNING_PRESETS) as TuningPresetId[]).map((id) => (
                <option key={id} value={id}>
                  {TUNING_PRESETS[id].label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-3 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-white">Режим для левши</div>
              <div className="text-xs text-slate-400">Зеркальный гриф справа налево</div>
            </div>
            <input
              type="checkbox"
              checked={settings.leftHanded}
              onChange={(e) => onUpdateSettings({ leftHanded: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
          </label>

          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-3 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-white">Подписи нот на целевой точке</div>
              <div className="text-xs text-slate-400">Показывать E2, A2, C4 над текущей нотой</div>
            </div>
            <input
              type="checkbox"
              checked={settings.showNoteNames}
              onChange={(e) => onUpdateSettings({ showNoteNames: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
          </label>

          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-3 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-white">Карта всех нот на грифе</div>
              <div className="text-xs text-slate-400">Нанести названия нот на каждый лад для запоминания</div>
            </div>
            <input
              type="checkbox"
              checked={settings.showFretboardNotes}
              onChange={(e) => onUpdateSettings({ showFretboardNotes: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
          </label>

          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-3 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-white">Нотный стан рядом с табами</div>
              <div className="text-xs text-slate-400">Выводить ноты на скрипичном ключе вместе с табулатурой</div>
            </div>
            <input
              type="checkbox"
              checked={settings.showStaffNotation}
              onChange={(e) => onUpdateSettings({ showStaffNotation: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
          </label>
        </div>

        {/* DSP Sliders */}
        <div className="space-y-4 pt-2 border-t border-slate-800">
          {onOpenCalibration && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2.5 text-xs">
              <p className="flex-1 min-w-52 text-slate-300">
                Усиление, порог тишины и чистота сигнала хранятся отдельно для каждого устройства.
                {micInput ? ` Сейчас: ${micInput}.` : ''}{' '}
                {calibratedAt
                  ? `Откалибровано ${new Date(calibratedAt).toLocaleDateString('ru-RU')}.`
                  : 'Калибровки ещё не было.'}
              </p>
              <button
                type="button"
                onClick={onOpenCalibration}
                className="rounded-xl bg-sky-400 px-3 py-2 font-bold text-slate-950 hover:bg-sky-300 cursor-pointer"
              >
                {calibratedAt ? 'Повторить калибровку' : 'Откалибровать'}
              </button>
            </div>
          )}
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-300 font-medium">
                Входное усиление сигнала (Input Gain)
              </span>
              <span className="font-mono text-emerald-400">
                {settings.inputGain.toFixed(1)}x
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={4}
              step={0.1}
              value={settings.inputGain}
              onChange={(e) => onUpdateSettings({ inputGain: Number(e.target.value) })}
              className="w-full accent-emerald-400"
            />
            <p className="text-[11px] text-slate-500">
              Помогает для тихих нейлоновых струн или пассивной электрогитары по USB-кабелю.
            </p>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-300 font-medium">
                Порог тишины (Noise Gate)
              </span>
              <span className="font-mono text-emerald-400">
                {Math.round(settings.noiseGate * 1000)}
              </span>
            </div>
            <input
              type="range"
              min={0.001}
              max={0.06}
              step={0.001}
              value={settings.noiseGate}
              onChange={(e) => onUpdateSettings({ noiseGate: Number(e.target.value) })}
              className="w-full accent-emerald-400"
            />
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Поставьте минимум (1), если тихие ноты обрезаются.</span>
              <button
                type="button"
                onClick={() => onUpdateSettings({ noiseGate: 0.001 })}
                className="text-sky-400 hover:text-sky-300 underline cursor-pointer"
              >
                Отключить гейт (мин.)
              </button>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-300 font-medium">
                Допуск точности по строю (центы)
              </span>
              <span className="font-mono text-emerald-400">±{settings.toleranceCents}c</span>
            </div>
            <input
              type="range"
              min={15}
              max={50}
              step={1}
              value={settings.toleranceCents}
              onChange={(e) =>
                onUpdateSettings({ toleranceCents: Number(e.target.value) })
              }
              className="w-full accent-emerald-400"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-300 font-medium">
                Требование к чистоте сигнала (защита от дребезга)
              </span>
              <span className="font-mono text-emerald-400">
                {Math.round(settings.minClarity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.7}
              max={0.95}
              step={0.01}
              value={settings.minClarity}
              onChange={(e) => onUpdateSettings({ minClarity: Number(e.target.value) })}
              className="w-full accent-emerald-400"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-300 font-medium">
                Время удержания ноты для зачёта
              </span>
              <span className="font-mono text-emerald-400">{settings.holdDurationMs} мс</span>
            </div>
            <input
              type="range"
              min={60}
              max={240}
              step={10}
              value={settings.holdDurationMs}
              onChange={(e) =>
                onUpdateSettings({ holdDurationMs: Number(e.target.value) })
              }
              className="w-full accent-emerald-400"
            />
          </div>
        </div>
      </div>

      {/* LAN HTTPS & Mobile Certificate Card */}
      <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Smartphone className="w-5 h-5 text-sky-400" />
          <h3 className="text-lg font-bold text-white">Телефон и локальная сеть (HTTPS)</h3>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          Для работы микрофона и USB-гитары на iPhone, iPad и Android по домашнему Wi-Fi требуется доверенный HTTPS-сертификат. Контейнер генерирует его автоматически.
        </p>

        <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Статус HTTPS:</span>
            <span
              className={`inline-flex items-center gap-1 font-semibold ${
                serverInfo?.tlsEnabled ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {serverInfo?.tlsEnabled ? 'Авто-TLS активен' : 'Внешний прокси / HTTP'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Адрес HTTPS:</span>
            <code className="text-sky-300">{serverInfo?.httpsUrl ?? '—'}</code>
          </div>
        </div>

        {serverInfo?.qrDataUrl && (
          <div className="flex flex-col items-center rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
            <img
              src={serverInfo.qrDataUrl}
              alt="QR код для телефона"
              className="w-40 h-40 rounded-xl bg-white p-1.5"
            />
            <span className="mt-2 text-[11px] text-slate-400">
              Отсканируйте камерой телефона
            </span>
          </div>
        )}

        <div className="flex flex-col gap-2">
          {serverInfo?.caCertAvailable && (
            <>
              <a
                href="/certs/guitarlearn-ca.mobileconfig"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                <Download className="w-4 h-4" />
                Профиль Apple (iPhone / iPad / Mac)
              </a>
              <a
                href={serverInfo.caCertUrl}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
              >
                <Download className="w-4 h-4" />
                Сертификат Android / Windows (.crt)
              </a>
            </>
          )}
          <a
            href="/setup-mobile"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            <ExternalLink className="w-4 h-4 text-sky-400" />
            Открыть пошаговую инструкцию iOS / Android
          </a>
        </div>

        {/* Security & Admin Password Card */}
        <div className="pt-4 mt-4 border-t border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-400" />
              <h4 className="text-sm font-bold text-white">
                Пароль администратора ({username || 'admin'})
              </h4>
            </div>
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Выйти
            </button>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-2.5">
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Текущий пароль"
              autoComplete="current-password"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Новый пароль (мин. 6)"
                autoComplete="new-password"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Повторите новый пароль"
                autoComplete="new-password"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {passMsg && (
              <p
                className={`text-xs ${
                  passMsg.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {passMsg.text}
              </p>
            )}

            <button
              type="submit"
              disabled={changingPass}
              className="w-full rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
            >
              {changingPass ? 'Сохранение...' : 'Сменить пароль администратора'}
            </button>
          </form>
          <p className="text-[11px] text-slate-500">
            Если забыли пароль: запустите контейнер с <code>RESET_AUTH=true</code>, чтобы сбросить пароль и задать новый при входе.
          </p>
        </div>
      </div>

      {/* Full-width AI / LLM Coach Configuration Card */}
      <div className="lg:col-span-12 rounded-2xl border border-purple-500/30 bg-gradient-to-br from-slate-900/90 via-slate-900/80 to-purple-950/30 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/20 text-purple-300">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">
                ИИ-наставник и генератор песен (Ollama / DeepSeek / OpenAI API)
              </h3>
              <p className="text-xs text-slate-400">
                Подключите любую OpenAI-совместимую модель для глубокого разбора вашей статистики, персональных советов и генерации новых песен.
              </p>
            </div>
          </div>

          {aiCfg && (
            <label className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer">
              <input
                type="checkbox"
                checked={aiCfg.enabled}
                onChange={(e) =>
                  setAiCfg((prev) =>
                    prev ? { ...prev, enabled: e.target.checked } : prev
                  )
                }
                className="h-4 w-4 accent-purple-500"
              />
              {aiCfg.enabled ? 'ИИ-наставник включён' : 'Включить ИИ-наставника'}
            </label>
          )}
        </div>

        {aiCfg && (
          <form onSubmit={handleSaveAiConfig} className="space-y-4">
            {/* Provider Quick Presets */}
            <div className="flex flex-wrap gap-2">
              {(Object.keys(AI_PRESETS) as AiProviderPreset[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSelectAiPreset(key)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    aiCfg.provider === key
                      ? 'border-purple-400 bg-purple-500/20 text-purple-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {AI_PRESETS[key].label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300">
                  Base URL (OpenAI-совместимый)
                </label>
                <input
                  type="text"
                  value={aiCfg.baseUrl}
                  onChange={(e) =>
                    setAiCfg((prev) =>
                      prev ? { ...prev, baseUrl: e.target.value } : prev
                    )
                  }
                  placeholder="https://api.deepseek.com/v1"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-400 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-300">
                    Модель {aiModels.length > 0 ? `(${aiModels.length} доступно)` : ''}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      void loadAiModels({
                        baseUrl: aiCfg.baseUrl,
                        apiKey: aiApiKeyInput.trim() || undefined,
                      })
                    }
                    disabled={aiLoadingModels}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-300 hover:text-purple-200 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${aiLoadingModels ? 'animate-spin' : ''}`}
                    />
                    {aiLoadingModels ? 'Загрузка...' : 'Обновить список'}
                  </button>
                </div>

                {aiModels.length > 0 ? (
                  <select
                    value={aiCfg.model}
                    onChange={(e) =>
                      setAiCfg((prev) =>
                        prev ? { ...prev, model: e.target.value } : prev
                      )
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-400 focus:outline-none"
                  >
                    {!aiModels.includes(aiCfg.model) && aiCfg.model && (
                      <option value={aiCfg.model}>{aiCfg.model} (текущая)</option>
                    )}
                    {aiModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={aiCfg.model}
                    onChange={(e) =>
                      setAiCfg((prev) =>
                        prev ? { ...prev, model: e.target.value } : prev
                      )
                    }
                    placeholder="deepseek-chat / qwen2.5:7b / gpt-4o-mini"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-400 focus:outline-none"
                  />
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300">
                  API-ключ{' '}
                  {aiCfg.hasApiKey && (
                    <span className="text-emerald-400 font-normal">
                      (сохранён: {aiCfg.apiKeyPreview})
                    </span>
                  )}
                </label>
                <input
                  type="password"
                  value={aiApiKeyInput}
                  onChange={(e) => setAiApiKeyInput(e.target.value)}
                  onBlur={() => {
                    if (aiApiKeyInput.trim() && aiCfg.baseUrl) {
                      void loadAiModels({
                        baseUrl: aiCfg.baseUrl,
                        apiKey: aiApiKeyInput.trim(),
                        silent: true,
                      });
                    }
                  }}
                  placeholder={
                    aiCfg.hasApiKey
                      ? 'Оставьте пустым, чтобы не менять ключ'
                      : 'sk-... (для локальной Ollama можно пустым)'
                  }
                  autoComplete="off"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                />
              </div>
            </div>

            {aiMsg && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                  aiMsg.type === 'ok'
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                    : 'border-rose-500/35 bg-rose-500/10 text-rose-200'
                }`}
              >
                {aiMsg.type === 'ok' && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                )}
                <span>{aiMsg.text}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={aiSaving}
                className="rounded-xl bg-purple-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-purple-400 cursor-pointer"
              >
                {aiSaving ? 'Сохранение...' : 'Сохранить настройки ИИ'}
              </button>
              <button
                type="button"
                onClick={handleTestAi}
                disabled={aiTesting}
                className="inline-flex items-center gap-1.5 rounded-xl border border-purple-400/40 bg-purple-500/15 px-4 py-2 text-xs font-semibold text-purple-200 hover:bg-purple-500/25 cursor-pointer"
              >
                <PlugZap className="w-3.5 h-3.5" />
                {aiTesting ? 'Проверяю связь...' : 'Проверить подключение'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
