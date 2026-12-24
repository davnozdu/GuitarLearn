import React, { useState } from 'react';
import { Guitar, Lock, ShieldCheck, Eye, EyeOff, ArrowRight } from 'lucide-react';
import type { AuthStatus } from '../../../shared/types';
import { api } from '../api/client';

interface AuthGateProps {
  setupRequired: boolean;
  onAuthenticated: (status: AuthStatus) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  setupRequired,
  onAuthenticated,
}) => {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (setupRequired) {
      if (password.length < 6) {
        setError('Пароль должен содержать минимум 6 символов.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Пароли не совпадают.');
        return;
      }
    } else if (!password) {
      setError('Введите пароль.');
      return;
    }

    setSubmitting(true);
    try {
      const status = setupRequired
        ? await api.setupAdmin(username, password)
        : await api.login(username, password);
      onAuthenticated(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка авторизации');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900/85 p-6 sm:p-8 shadow-2xl shadow-black/60 backdrop-blur-xl space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-sky-500 text-slate-950 shadow-lg shadow-emerald-500/25">
            <Guitar className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-black text-white tracking-tight">GuitarLearn</h1>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
            {setupRequired ? (
              <>
                <ShieldCheck className="w-3.5 h-3.5" />
                Первая настройка администратора
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5" />
                Вход в тренажёр
              </>
            )}
          </div>
          <p className="text-xs text-slate-400 leading-relaxed pt-1">
            {setupRequired
              ? 'Задайте пароль администратора для защиты ваших настроек, прогресса, песен и аудиозаписей в локальной сети.'
              : 'Введите пароль администратора для доступа к тренажёру и записям.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">
              Логин администратора
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              placeholder="admin"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">
              {setupRequired ? 'Новый пароль (мин. 6 символов)' : 'Пароль'}
            </label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={setupRequired ? 'new-password' : 'current-password'}
                autoFocus
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 pr-10 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                tabIndex={-1}
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {setupRequired && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">
                Повторите пароль
              </label>
              <input
                type={showPass ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                placeholder="••••••••"
              />
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/20 transition cursor-pointer disabled:opacity-60"
          >
            {submitting
              ? 'Проверка...'
              : setupRequired
                ? 'Сохранить пароль и начать'
                : 'Войти'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="pt-2 border-t border-slate-800/80 text-center text-[11px] text-slate-400 space-y-1">
          <div>
            Сессия сохраняется на 30 дней в защищённой HttpOnly cookie.
          </div>
          <a
            href="/setup-mobile"
            className="inline-block text-sky-400 hover:text-sky-300 underline"
          >
            Настройка HTTPS-сертификата для телефона →
          </a>
        </div>
      </div>
    </div>
  );
};
