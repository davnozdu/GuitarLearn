import React from 'react';
import { Flame, Clock, Target, Award, Trash2, AlertCircle, Disc3 } from 'lucide-react';
import type { ProgressStats, RecordingItem } from '../../../shared/types';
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
