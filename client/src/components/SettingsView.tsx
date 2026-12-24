import React, { useState } from 'react';
import { ShieldCheck, Download, Smartphone, ExternalLink, KeyRound, LogOut } from 'lucide-react';
import type { GuitarType, ServerInfo, UserSettings } from '../../../shared/types';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import { api } from '../api/client';

interface SettingsViewProps {
  settings: UserSettings;
  serverInfo: ServerInfo | null;
  username: string | null;
  onSelectGuitarType: (guitarType: GuitarType) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onLogout: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  serverInfo,
  username,
  onSelectGuitarType,
  onUpdateSettings,
  onLogout,
}) => {
  const activePreset = INSTRUMENT_PRESETS[settings.guitarType];
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passMsg, setPassMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [changingPass, setChangingPass] = useState(false);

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
              <div className="text-sm font-medium text-white">Подписи нот на грифе</div>
              <div className="text-xs text-slate-400">Показывать E2, A2, C4 над точкой</div>
            </div>
            <input
              type="checkbox"
              checked={settings.showNoteNames}
              onChange={(e) => onUpdateSettings({ showNoteNames: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
          </label>
        </div>

        {/* DSP Sliders */}
        <div className="space-y-4 pt-2 border-t border-slate-800">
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
              min={0.004}
              max={0.08}
              step={0.002}
              value={settings.noiseGate}
              onChange={(e) => onUpdateSettings({ noiseGate: Number(e.target.value) })}
              className="w-full accent-emerald-400"
            />
            <p className="text-[11px] text-slate-500">
              Увеличьте, если микрофон ловит шум комнаты; уменьшите, если тихо слышно гитару.
            </p>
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
    </div>
  );
};
