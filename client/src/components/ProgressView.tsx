import React, { useMemo, useState } from 'react';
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
  BookHeart,
  Calendar,
  Bell,
  Trophy,
  Download,
  Send,
  AudioWaveform,
} from 'lucide-react';
import { localDateKey } from '../localDate';
import type {
  AiAnalysisResponse,
  DiaryEntry,
  DiaryMood,
  ProgressStats,
  RecordingItem,
  UserSettings,
} from '../../../shared/types';
import {
  transcribeAudioWithSpotifyAI,
  type SpotifyBasicPitchResult,
} from '../audio/basicPitchEngine';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import { getEffectiveTuning } from '../audio/effectiveTuning';
import { api } from '../api/client';

interface ProgressViewProps {
  stats: ProgressStats | null;
  recordings: RecordingItem[];
  diaryEntries: DiaryEntry[];
  settings: UserSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onRefresh: () => void;
}

const MOOD_META: Record<DiaryMood, { emoji: string; label: string; style: string }> = {
  great: {
    emoji: '🔥',
    label: 'В потоке / кайф',
    style: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
  },
  good: {
    emoji: '👍',
    label: 'Хорошо позанимался',
    style: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
  },
  tired: {
    emoji: '🤏',
    label: 'Пальцы устали',
    style: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
  },
};

function downloadReminderIcs(timeHHMM: string, goalMinutes: number): void {
  const [hhStr, mmStr] = (timeHHMM || '20:00').split(':');
  const hh = String(Math.max(0, Math.min(23, Number(hhStr) || 20))).padStart(2, '0');
  const mm = String(Math.max(0, Math.min(59, Number(mmStr) || 0))).padStart(2, '0');
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GuitarLearn//Practice Reminder//RU',
    'BEGIN:VEVENT',
    `UID:guitarlearn-daily-${Date.now()}@local`,
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d{3}/g, '')}`,
    `DTSTART:${y}${m}${d}T${hh}${mm}00`,
    `DURATION:PT${goalMinutes}M`,
    'RRULE:FREQ=DAILY',
    `SUMMARY:🎸 GuitarLearn — ${goalMinutes} минут на гитаре`,
    'DESCRIPTION:Короткое ежедневное занятие в GuitarLearn: настройка, разминка и любимая песня!',
    'BEGIN:VALARM',
    'TRIGGER:-PT5M',
    'ACTION:DISPLAY',
    'DESCRIPTION:Пора на 10-минутку с гитарой!',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'guitarlearn-reminder.ics';
  a.click();
  URL.revokeObjectURL(url);
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  stats,
  recordings,
  diaryEntries,
  settings,
  onUpdateSettings,
  onRefresh,
}) => {
  const [aiReport, setAiReport] = useState<AiAnalysisResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Diary composer state
  const [diaryMood, setDiaryMood] = useState<DiaryMood>('great');
  const [diaryText, setDiaryText] = useState('');
  const [diaryLesson, setDiaryLesson] = useState('');
  const [savingDiary, setSavingDiary] = useState(false);
  const [notifMsg, setNotifMsg] = useState<string | null>(null);

  // On-device Spotify Basic Pitch Take X-Ray analysis per recording
  const [xrayByRecId, setXrayByRecId] = useState<
    Record<string, { loading: boolean; pct: number; data?: SpotifyBasicPitchResult; error?: string }>
  >({});

  const handleRunSpotifyXray = async (rec: RecordingItem) => {
    setXrayByRecId((prev) => ({
      ...prev,
      [rec.id]: { loading: true, pct: 5 },
    }));
    try {
      const preset = INSTRUMENT_PRESETS[settings.guitarType];
      const tuning = getEffectiveTuning(settings);
      const data = await transcribeAudioWithSpotifyAI(rec.audioUrl, {
        semitoneOffset: tuning,
        maxNotes: 120,
        onProgress: (pct) => {
          setXrayByRecId((prev) => ({
            ...prev,
            [rec.id]: { ...prev[rec.id], loading: true, pct },
          }));
        },
      });
      setXrayByRecId((prev) => ({
        ...prev,
        [rec.id]: { loading: false, pct: 100, data },
      }));
    } catch (err) {
      setXrayByRecId((prev) => ({
        ...prev,
        [rec.id]: {
          loading: false,
          pct: 0,
          error: err instanceof Error ? err.message : 'Ошибка анализа записи',
        },
      }));
    }
  };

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

  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deleteAndRefresh = async (remove: () => Promise<unknown>) => {
    setDeleteError(null);
    try {
      await remove();
      onRefresh();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Не удалось удалить запись.');
    }
  };

  const handleDeleteRecording = async (id: string) => {
    await deleteAndRefresh(() => api.deleteRecording(id));
  };

  const handleAddDiary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!diaryText.trim()) return;
    setSavingDiary(true);
    try {
      await api.createDiaryEntry({
        mood: diaryMood,
        text: diaryText.trim(),
        lessonTitle: diaryLesson.trim(),
      });
      setDiaryText('');
      setDiaryLesson('');
      onRefresh();
    } finally {
      setSavingDiary(false);
    }
  };

  const handleDeleteDiary = async (id: string) => {
    await deleteAndRefresh(() => api.deleteDiaryEntry(id));
  };

  const handleRequestBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setNotifMsg('Ваш браузер не поддерживает уведомления — используйте файл .ics для календаря.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setNotifMsg('Уведомления разрешены! А для 100% надёжности на телефоне скачайте .ics для календаря.');
      new Notification('🎸 GuitarLearn', {
        body: `Ежедневная цель: ${settings.dailyGoalMinutes} мин в ${settings.reminderTime || '20:00'}`,
      });
    } else {
      setNotifMsg('Уведомления отклонены браузером. Можно скачать .ics-файл для календаря.');
    }
  };

  const todayIso = localDateKey();
  const todayMinutes =
    stats?.dailyMinutes.find((d) => d.date === todayIso)?.minutes ?? 0;
  const goalMinutes = settings.dailyGoalMinutes || 15;
  const goalPct = Math.min(100, Math.round((todayMinutes / goalMinutes) * 100));

  // Build 42-day activity calendar heatmap (6 weeks)
  const heatmapDays = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of stats?.dailyMinutes ?? []) {
      map.set(d.date, d.minutes);
    }
    for (const s of stats?.recentSessions ?? []) {
      const day = s.createdAt.slice(0, 10);
      if (!map.has(day)) {
        map.set(day, Math.max(1, Math.round(s.durationSec / 60)));
      }
    }
    const arr: { date: string; minutes: number }[] = [];
    for (let i = 41; i >= 0; i--) {
      const dt = new Date(Date.now() - i * 86_400_000);
      const key = localDateKey(dt);
      arr.push({ date: key, minutes: map.get(key) ?? 0 });
    }
    return arr;
  }, [stats]);

  // Achievements computed dynamically from real SQLite stats!
  const achievements = useMemo(() => {
    const sessions = stats?.totalSessions ?? 0;
    const streak = stats?.streakDays ?? 0;
    const bestBpm = Math.max(0, ...Object.values(stats?.bestBpmByLesson ?? {}));
    const avgAcc = stats?.averageAccuracy ?? 0;
    const completed = stats?.completedLessonIds.length ?? 0;
    return [
      { id: 'first', icon: '🎸', title: 'Первый аккорд', desc: 'Пройти 1 занятие', unlocked: sessions >= 1 },
      { id: 'streak3', icon: '🔥', title: 'Серия 3 дня', desc: 'Играть 3 дня подряд', unlocked: streak >= 3 },
      { id: 'five', icon: '⭐', title: '5 мелодий', desc: 'Пройти 5 разных уроков', unlocked: completed >= 5 },
      { id: 'clean', icon: '🎯', title: 'Снайпер', desc: 'Средняя точность ≥ 85%', unlocked: sessions >= 2 && avgAcc >= 85 },
      { id: 'speed90', icon: '⚡', title: 'Быстрые пальцы', desc: 'Достичь 90+ BPM', unlocked: bestBpm >= 90 },
      { id: 'rec', icon: '🎙️', title: 'Первый дубль', desc: 'Сохранить аудиозапись', unlocked: recordings.length >= 1 },
      { id: 'diary', icon: '📓', title: 'Дневник музыканта', desc: 'Сделать запись в дневнике', unlocked: diaryEntries.length >= 1 },
      { id: 'goal', icon: '🏆', title: 'Цель дня!', desc: `Отыграть ${goalMinutes} мин за день`, unlocked: todayMinutes >= goalMinutes },
    ];
  }, [stats, recordings.length, diaryEntries.length, todayMinutes, goalMinutes]);

  const unlockedCount = achievements.filter((a) => a.unlocked).length;

  const maxMinutes = Math.max(
    10,
    ...(stats?.dailyMinutes.map((d) => d.minutes) ?? [10])
  );

  return (
    <div className="space-y-6">
      {deleteError && (
        <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {deleteError}
        </p>
      )}
      {/* KPI cards + Daily Goal Ring */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {/* Daily Goal Ring Card */}
        <div className="col-span-2 lg:col-span-1 rounded-2xl border border-emerald-500/35 bg-emerald-950/25 p-4 flex items-center gap-3">
          <svg viewBox="0 0 56 56" className="w-14 h-14 shrink-0">
            <circle cx="28" cy="28" r="22" fill="none" stroke="#1e293b" strokeWidth="6" />
            <circle
              cx="28"
              cy="28"
              r="22"
              fill="none"
              stroke={goalPct >= 100 ? '#fbbf24' : '#34d399'}
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={2 * Math.PI * 22}
              strokeDashoffset={2 * Math.PI * 22 * (1 - goalPct / 100)}
              transform="rotate(-90 28 28)"
            />
            <text x="28" y="32" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="900">
              {goalPct}%
            </text>
          </svg>
          <div>
            <div className="text-[11px] font-bold text-emerald-300">Цель дня</div>
            <div className="text-lg font-black text-white">
              {todayMinutes} / {goalMinutes} м
            </div>
          </div>
        </div>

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
            Всего практики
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

      {/* Guitarist Diary + Daily Goal & Calendar Reminder */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Practice Diary */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <BookHeart className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="text-base font-bold text-white">Дневник гитариста</h3>
              <p className="text-xs text-slate-400">
                Отмечайте победы и ощущения в пальцах — через месяц будет невероятно приятно перечитать!
              </p>
            </div>
          </div>

          <form onSubmit={handleAddDiary} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/75 p-3.5">
            <div className="flex flex-wrap gap-1.5 text-xs">
              {(Object.keys(MOOD_META) as DiaryMood[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDiaryMood(m)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-semibold cursor-pointer transition ${
                    diaryMood === m
                      ? MOOD_META[m].style
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>{MOOD_META[m].emoji}</span>
                  {MOOD_META[m].label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={diaryLesson}
                onChange={(e) => setDiaryLesson(e.target.value)}
                placeholder="Что играли? (опц.)"
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <input
                type="text"
                value={diaryText}
                onChange={(e) => setDiaryText(e.target.value)}
                placeholder="Например: Em → Am наконец-то получился без паузы!"
                className="sm:col-span-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingDiary || !diaryText.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {savingDiary ? 'Сохраняю...' : 'Записать в дневник'}
              </button>
            </div>
          </form>

          {diaryEntries.length === 0 ? (
            <p className="text-xs text-slate-500">
              Записей пока нет — оставьте свою первую заметку после сегодняшнего занятия!
            </p>
          ) : (
            <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
              {diaryEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/65 p-3 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold ${MOOD_META[entry.mood].style}`}
                      >
                        {MOOD_META[entry.mood].emoji} {MOOD_META[entry.mood].label}
                      </span>
                      {entry.lessonTitle && (
                        <span className="font-semibold text-sky-300">{entry.lessonTitle}</span>
                      )}
                      <span className="text-slate-500">
                        {new Date(entry.createdAt).toLocaleString('ru-RU')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed">{entry.text}</p>
                  </div>
                  <button
                    onClick={() => void handleDeleteDiary(entry.id)}
                    className="rounded-lg p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                    title="Удалить заметку"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 42-Day Heatmap Calendar + Daily Reminder Settings */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-5 h-5 text-sky-400" />
              <div>
                <h3 className="text-base font-bold text-white">Календарь занятий (6 недель)</h3>
                <p className="text-xs text-slate-400">
                  Каждый зелёный квадратик — день с гитарой в руках
                </p>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 rounded-xl border border-slate-800 bg-slate-950/75 p-3">
              {heatmapDays.map((d) => {
                const intensity =
                  d.minutes === 0
                    ? 'bg-slate-800/80'
                    : d.minutes < 5
                      ? 'bg-emerald-900/80 border border-emerald-700/50'
                      : d.minutes < 15
                        ? 'bg-emerald-600/80'
                        : 'bg-emerald-400 shadow-sm shadow-emerald-400/40';
                return (
                  <div
                    key={d.date}
                    title={`${d.date}: ${d.minutes} мин`}
                    className={`h-6 rounded-md transition ${intensity} ${
                      d.date === todayIso ? 'ring-2 ring-sky-400' : ''
                    }`}
                  />
                );
              })}
            </div>
          </div>

          {/* Goal & Reminder Controls */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/75 p-4 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-bold text-white">
              <Bell className="w-4 h-4 text-amber-400" />
              Цель дня и напоминания
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-slate-400">Цель (мин/день):</span>
                <select
                  value={settings.dailyGoalMinutes}
                  onChange={(e) =>
                    onUpdateSettings({ dailyGoalMinutes: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white font-semibold"
                >
                  {[5, 10, 15, 20, 30].map((m) => (
                    <option key={m} value={m}>
                      {m} минут
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-400">Время напоминания:</span>
                <input
                  type="time"
                  value={settings.reminderTime || '20:00'}
                  onChange={(e) => onUpdateSettings({ reminderTime: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white font-semibold"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleRequestBrowserNotifications()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 font-bold text-amber-200 hover:bg-amber-500/25 cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                В браузере
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadReminderIcs(settings.reminderTime || '20:00', goalMinutes)
                }
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 py-2 font-bold text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                title="Скачать повторяющееся напоминание для Apple Calendar / Google Calendar"
              >
                <Download className="w-3.5 h-3.5" />
                В календарь (.ics)
              </button>
            </div>
            {notifMsg && <p className="text-[11px] text-emerald-300">{notifMsg}</p>}
          </div>
        </div>
      </div>

      {/* Achievements Showcase */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-400" />
            <h3 className="text-base font-bold text-white">
              Достижения ({unlockedCount} / {achievements.length})
            </h3>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {achievements.map((ach) => (
            <div
              key={ach.id}
              className={`rounded-xl border p-3 flex items-center gap-2.5 transition ${
                ach.unlocked
                  ? 'border-amber-400/45 bg-amber-500/10'
                  : 'border-slate-800 bg-slate-950/50 opacity-50 grayscale'
              }`}
            >
              <span className="text-2xl shrink-0">{ach.icon}</span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">{ach.title}</div>
                <div className="text-[10px] text-slate-400 truncate">{ach.desc}</div>
              </div>
            </div>
          ))}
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
            {recordings.map((rec) => {
              const xray = xrayByRecId[rec.id];
              return (
                <div
                  key={rec.id}
                  className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <audio
                        controls
                        preload="none"
                        src={rec.audioUrl}
                        className="h-9 max-w-[230px]"
                      />
                      <button
                        onClick={() => void handleRunSpotifyXray(rec)}
                        disabled={xray?.loading}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer disabled:opacity-60"
                        title="Разобрать этот дубль полифонической нейросетью Spotify Basic Pitch на вашем устройстве"
                      >
                        {xray?.loading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <AudioWaveform className="w-3.5 h-3.5" />
                        )}
                        {xray?.loading ? `${xray.pct}%` : 'Spotify AI'}
                      </button>
                      <button
                        onClick={() => handleDeleteRecording(rec.id)}
                        className="rounded-lg border border-slate-800 p-2 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                        title="Удалить запись"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {xray?.error && (
                    <div className="text-xs text-rose-300">{xray.error}</div>
                  )}

                  {xray?.data && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-3 text-xs space-y-2">
                      <div className="flex flex-wrap items-center gap-3 text-slate-200">
                        <span className="font-bold text-emerald-300">
                          🎧 Рентген дубля (Spotify Basic Pitch):
                        </span>
                        <span>
                          Распознано нот: <strong className="text-white">{xray.data.notes.length}</strong>
                        </span>
                        <span>
                          Темп: <strong className="text-sky-300">~{xray.data.estimatedBpm} BPM</strong>
                        </span>
                        <span>
                          Полифония: <strong className="text-amber-300">до {xray.data.maxPolyphony} струн</strong>
                        </span>
                        <span>
                          Диапазон: <strong>{xray.data.pitchRange}</strong>
                        </span>
                        <span>
                          Уверенность: <strong className="text-emerald-400">{xray.data.avgConfidence}%</strong>
                        </span>
                      </div>
                      {xray.data.detectedChords.length > 0 && (
                        <div className="text-amber-200">
                          Услышанные аккорды:{' '}
                          <strong>{xray.data.detectedChords.join(' → ')}</strong>
                        </div>
                      )}
                      {xray.data.notes.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {xray.data.notes.slice(0, 20).map((n, idx) => (
                            <span
                              key={idx}
                              className="rounded bg-slate-900 border border-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-300"
                            >
                              {n.noteName} ({n.ruNoteName})
                            </span>
                          ))}
                          {xray.data.notes.length > 20 && (
                            <span className="text-[10px] text-slate-500 self-center">
                              +{xray.data.notes.length - 20} нот
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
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
