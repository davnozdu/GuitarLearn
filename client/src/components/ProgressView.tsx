import React, { useState } from 'react';
import {
  Flame,
  Clock,
  Target,
  Award,
  Trash2,
  AlertCircle,
  Disc3,
  Sparkles,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import type {
  AiAnalysisResponse,
  ProgressStats,
  RecordingItem,
} from '../../../shared/types';
import { api } from '../api/client';

interface ProgressViewProps {
  stats: ProgressStats | null;
  recordings: RecordingItem[];
  onRefresh: () => void;
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  stats,
  recordings,
  onRefresh,
}) => {
  const [aiReport, setAiReport] = useState<AiAnalysisResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const handleAnalyzeProgress = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const report = await api.analyzeWithAi({ scope: 'progress' });
      setAiReport(report);
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : 'Не удалось получить анализ от ИИ'
      );
    } finally {
      setAiLoading(false);
    }
  };
  const handleDeleteRecording = async (id: string) => {
    await api.deleteRecording(id);
    onRefresh();
  };

  const maxMinutes = Math.max(
    10,
    ...(stats?.dailyMinutes.map((d) => d.minutes) ?? [10])
  );

  return (
    <div className="space-y-6">
      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Flame className="w-4 h-4 text-amber-400" />
            Серия занятий
          </div>
          <div className="mt-2 text-3xl font-black text-white">
            {stats?.streakDays ?? 0}{' '}
            <span className="text-sm font-normal text-slate-400">дн.</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Clock className="w-4 h-4 text-sky-400" />
            Время практики
          </div>
          <div className="mt-2 text-3xl font-black text-white">
            {stats?.totalPracticeMinutes ?? 0}{' '}
            <span className="text-sm font-normal text-slate-400">мин</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Target className="w-4 h-4 text-emerald-400" />
            Средняя точность
          </div>
          <div className="mt-2 text-3xl font-black text-emerald-400">
            {stats?.averageAccuracy ?? 0}%
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Award className="w-4 h-4 text-purple-400" />
            Пройдено уроков
          </div>
          <div className="mt-2 text-3xl font-black text-white">
            {stats?.completedLessonIds.length ?? 0}
          </div>
        </div>
      </div>

      {/* AI Progress Coach Analysis Card */}
      <div className="rounded-2xl border border-purple-500/30 bg-gradient-to-r from-purple-950/40 via-slate-900/80 to-sky-950/30 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/20 text-purple-300 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">
                ИИ-разбор статистики и персональный план
              </h3>
              <p className="text-xs text-slate-300">
                Нейросеть (Ollama / DeepSeek / OpenAI) проанализирует ваши подходы, точность, рекорды BPM и проблемные ноты.
              </p>
            </div>
          </div>

          <button
            onClick={handleAnalyzeProgress}
            disabled={aiLoading}
            className="inline-flex items-center gap-2 rounded-xl bg-purple-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-purple-400 shadow-lg shadow-purple-500/20 cursor-pointer disabled:opacity-60"
          >
            {aiLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            {aiLoading ? 'Анализирую статистику...' : 'Проанализировать с ИИ'}
          </button>
        </div>

        {aiError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {aiError}
          </div>
        )}

        {aiReport && (
          <div className="rounded-2xl border border-purple-500/25 bg-slate-950/75 p-4 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm text-slate-100 leading-relaxed">{aiReport.summary}</p>
              <span className="rounded-full bg-purple-500/15 px-2.5 py-0.5 text-[10px] font-mono text-purple-300 shrink-0">
                {aiReport.modelUsed}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              {aiReport.strengths.length > 0 && (
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 space-y-1.5">
                  <div className="font-bold text-emerald-300 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Что уже хорошо
                  </div>
                  <ul className="space-y-1 text-emerald-100/90">
                    {aiReport.strengths.map((item, i) => (
                      <li key={i}>• {item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {aiReport.focusAreas.length > 0 && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 space-y-1.5">
                  <div className="font-bold text-amber-300">Где усилить работу</div>
                  <ul className="space-y-1 text-amber-100/90">
                    {aiReport.focusAreas.map((item, i) => (
                      <li key={i}>• {item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {aiReport.nextSteps.length > 0 && (
                <div className="rounded-xl border border-sky-500/25 bg-sky-500/10 p-3 space-y-1.5">
                  <div className="font-bold text-sky-300">План на следующее занятие</div>
                  <ul className="space-y-1 text-sky-100/90">
                    {aiReport.nextSteps.map((item, i) => (
                      <li key={i}>• {item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 14-day Activity Chart + Problem Notes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
          <h3 className="text-base font-bold text-white mb-1">Активность за 14 дней</h3>
          <p className="text-xs text-slate-400 mb-4">
            Минуты практики и средняя точность по дням
          </p>

          <div className="flex items-end gap-2 h-40 pt-4">
            {(stats?.dailyMinutes ?? []).map((day) => {
              const heightPct = Math.round((day.minutes / maxMinutes) * 100);
              return (
                <div
                  key={day.date}
                  className="flex-1 flex flex-col items-center justify-end h-full group"
                >
                  <div className="text-[10px] text-slate-400 opacity-0 group-hover:opacity-100 transition mb-1">
                    {day.minutes}м
                  </div>
                  <div
                    className={`w-full rounded-t-md transition-all ${
                      day.minutes > 0
                        ? 'bg-gradient-to-t from-emerald-600 to-sky-400'
                        : 'bg-slate-800/80'
                    }`}
                    style={{ height: `${Math.max(4, heightPct)}%` }}
                    title={`${day.date}: ${day.minutes} мин, точность ${day.accuracy}%`}
                  />
                  <div className="mt-1.5 text-[10px] text-slate-500">
                    {day.date.slice(8)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
          <div className="flex items-center gap-2 mb-3">
            <AlertCircle className="w-4 h-4 text-amber-400" />
            <h3 className="text-base font-bold text-white">Проблемные ноты</h3>
          </div>
          {!stats || stats.topProblemNotes.length === 0 ? (
            <p className="text-sm text-slate-400">
              Пока недостаточно данных — пройдите пару уроков, и тренажёр подскажет, какие струны и лады требуют внимания.
            </p>
          ) : (
            <div className="space-y-2">
              {stats.topProblemNotes.map((pn) => (
                <div
                  key={`${pn.string}:${pn.fret}`}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-bold text-white">{pn.noteName}</span>
                    <span className="text-slate-400 ml-2">
                      Струна {pn.string}, лад {pn.fret}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-slate-300">
                    <span>Чистота {Math.round(pn.avgClarity * 100)}%</span>
                    <span className="text-amber-300">±{pn.avgCentsOff}c</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Saved Internal Audio Recordings */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Disc3 className="w-5 h-5 text-rose-400" />
            <div>
              <h3 className="text-base font-bold text-white">
                Внутренние записи ({recordings.length})
              </h3>
              <p className="text-xs text-slate-400">
                Сравнивайте звучание своих старых и новых дублей прямо с сервера
              </p>
            </div>
          </div>
        </div>

        {recordings.length === 0 ? (
          <p className="text-sm text-slate-400">
            Записей пока нет. Включите галочку «Записать дубль» в уроке или нажмите «Записать дубль» в режиме свободной игры.
          </p>
        ) : (
          <div className="space-y-3">
            {recordings.map((rec) => (
              <div
                key={rec.id}
                className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-white truncate">
                    {rec.lessonTitle}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span>{new Date(rec.createdAt).toLocaleString('ru-RU')}</span>
                    <span>• {Math.round(rec.durationSec)} сек</span>
                    <span>• {rec.bpm} BPM</span>
                    {rec.accuracy !== null && (
                      <span className="text-emerald-400 font-semibold">
                        • Точность {rec.accuracy}%
                      </span>
                    )}
                    {rec.avgClarity !== null && (
                      <span className="text-sky-400">
                        • Чистота {Math.round(rec.avgClarity * 100)}%
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <audio
                    controls
                    preload="none"
                    src={rec.audioUrl}
                    className="h-9 max-w-[260px]"
                  />
                  <button
                    onClick={() => handleDeleteRecording(rec.id)}
                    className="rounded-lg border border-slate-800 p-2 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                    title="Удалить запись"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Practice Sessions */}
      {stats && stats.recentSessions.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
          <h3 className="text-base font-bold text-white mb-3">История подходов</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 pr-3">Дата</th>
                  <th className="py-2 pr-3">Урок / Песня</th>
                  <th className="py-2 pr-3">Темп</th>
                  <th className="py-2 pr-3">Точность</th>
                  <th className="py-2 pr-3">Чистота</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {stats.recentSessions.map((s) => (
                  <tr key={s.id} className="text-slate-200">
                    <td className="py-2 pr-3 text-slate-400 whitespace-nowrap">
                      {new Date(s.createdAt).toLocaleString('ru-RU')}
                    </td>
                    <td className="py-2 pr-3 font-medium">{s.lessonTitle}</td>
                    <td className="py-2 pr-3">{s.bpm} BPM</td>
                    <td className="py-2 pr-3 font-bold text-emerald-400">{s.accuracy}%</td>
                    <td className="py-2 pr-3 text-sky-300">
                      {Math.round(s.avgClarity * 100)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
