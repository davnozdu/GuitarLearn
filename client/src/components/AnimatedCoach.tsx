import React, { useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  X,
  Flame,
  Clock,
  Play,
  Trophy,
  MessageCircle,
  Bell,
} from 'lucide-react';
import { localDateKey } from '../localDate';
import type { ProgressStats, UserSettings } from '../../../shared/types';

export interface AnimatedCoachProps {
  stats: ProgressStats | null;
  settings: UserSettings;
  onStartQuick10Min: () => void;
  onOpenJourney: () => void;
  onOpenArcade: () => void;
  onOpenDiary: () => void;
}

type CoachMood = 'happy' | 'cheer' | 'encourage' | 'remind';

export const AnimatedCoach: React.FC<AnimatedCoachProps> = ({
  stats,
  settings,
  onStartQuick10Min,
  onOpenJourney,
  onOpenArcade,
  onOpenDiary,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [tipIndex, setTipIndex] = useState(0);
  const [reminderBadge, setReminderBadge] = useState(false);

  const todayIso = localDateKey();
  const todayMinutes = useMemo(() => {
    const today = stats?.dailyMinutes.find((d) => d.date === todayIso);
    return today?.minutes ?? 0;
  }, [stats, todayIso]);

  const goalMinutes = settings.dailyGoalMinutes || 15;
  const goalPct = Math.min(100, Math.round((todayMinutes / goalMinutes) * 100));
  const goalDone = todayMinutes >= goalMinutes;

  // Check if user's daily reminder time has arrived and they haven't practiced yet
  useEffect(() => {
    if (!settings.reminderTime || todayMinutes > 0) {
      setReminderBadge(false);
      return;
    }
    const check = () => {
      const [hh, mm] = settings.reminderTime.split(':').map(Number);
      if (Number.isNaN(hh) || Number.isNaN(mm)) return;
      const now = new Date();
      const passed =
        now.getHours() > hh || (now.getHours() === hh && now.getMinutes() >= mm);
      setReminderBadge(passed);
    };
    check();
    const id = window.setInterval(check, 60_000);
    return () => window.clearInterval(id);
  }, [settings.reminderTime, todayMinutes]);

  // Build contextual friendly Russian messages based on real user stats!
  const messages = useMemo(() => {
    const list: { mood: CoachMood; text: string; ctaLabel: string; action: () => void }[] = [];

    if (goalDone) {
      list.push({
        mood: 'cheer',
        text: `Огонь! Цель на сегодня выполнена (${todayMinutes} из ${goalMinutes} мин) 🎉 Хочешь закрепить рекорд в 60-секундной мини-игре?`,
        ctaLabel: 'Игры 60 сек',
        action: onOpenArcade,
      });
    } else if (todayMinutes === 0) {
      const streakText =
        stats && stats.streakDays > 0
          ? `У тебя уже серия ${stats.streakDays} дн. 🔥 — не дай огоньку погаснуть!`
          : 'Давай начнём мягко — всего 10 минут без напряжения!';
      list.push({
        mood: reminderBadge ? 'remind' : 'happy',
        text: `Привет! Сегодня мы ещё не брали гитару. ${streakText}`,
        ctaLabel: 'Запустить 10-минутку',
        action: onStartQuick10Min,
      });
    } else {
      const left = Math.max(1, goalMinutes - todayMinutes);
      list.push({
        mood: 'happy',
        text: `Отличное начало! Сегодня уже ${todayMinutes} мин — осталось всего ${left} мин до дневной цели!`,
        ctaLabel: 'Продолжить путь',
        action: onOpenJourney,
      });
    }

    if (stats && stats.topProblemNotes.length > 0) {
      const top = stats.topProblemNotes[0];
      list.push({
        mood: 'encourage',
        text: `Я заметил, что нота ${top.noteName} (струна ${top.string}, лад ${top.fret}) иногда звучит неровно. Поставь палец ближе к металлическому порожку — сразу зазвенит чисто!`,
        ctaLabel: 'Открыть путь',
        action: onOpenJourney,
      });
    }

    list.push({
      mood: 'happy',
      text: 'Совет наставника: лучше 10 минут каждый день, чем 2 часа раз в неделю. Запиши свои ощущения в дневник после игры!',
      ctaLabel: 'Открыть дневник',
      action: onOpenDiary,
    });

    return list;
  }, [
    goalDone,
    todayMinutes,
    goalMinutes,
    stats,
    reminderBadge,
    onOpenArcade,
    onStartQuick10Min,
    onOpenJourney,
    onOpenDiary,
  ]);

  const activeMsg = messages[tipIndex % messages.length];

  return (
    <div className="fixed bottom-20 md:bottom-5 right-4 z-40 flex flex-col items-end gap-2.5 max-w-[330px]">
      {/* Expanded Speech Bubble Card */}
      {expanded && (
        <div className="rounded-3xl border border-emerald-500/40 bg-slate-900/95 backdrop-blur-xl p-4 shadow-2xl shadow-black/60 space-y-3 coach-pop-in">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black text-emerald-300">
                Маэстро Струна
              </span>
              {stats && stats.streakDays > 0 && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                  <Flame className="w-3 h-3" />
                  {stats.streakDays} дн.
                </span>
              )}
            </div>
            <button
              onClick={() => setExpanded(false)}
              className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer"
              aria-label="Свернуть помощника"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs sm:text-sm text-slate-100 leading-relaxed">
            {activeMsg.text}
          </p>

          {/* Daily Goal Mini Progress */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400 inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-sky-400" />
                Цель на сегодня
              </span>
              <span className="font-bold text-emerald-300">
                {todayMinutes} / {goalMinutes} мин
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 to-sky-400 transition-all duration-300"
                style={{ width: `${goalPct}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => {
                setExpanded(false);
                activeMsg.action();
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {activeMsg.ctaLabel}
            </button>
            <button
              onClick={() => setTipIndex((i) => i + 1)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-2.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
              title="Ещё совет"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              Ещё
            </button>
          </div>
        </div>
      )}

      {/* Animated SVG Guitar Pick Mascot Button */}
      <button
        onClick={() => setExpanded((v) => !v)}
        className="group relative flex items-center gap-2 rounded-full border border-emerald-500/45 bg-slate-900/95 pl-2 pr-3.5 py-1.5 shadow-2xl shadow-emerald-950/70 hover:border-emerald-400 transition cursor-pointer"
        title="Нажмите, чтобы поговорить с Маэстро Струной"
      >
        {/* Notification Ping if daily reminder triggered */}
        {reminderBadge && !expanded && (
          <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-400 text-slate-950 shadow animate-bounce">
            <Bell className="w-3 h-3" />
          </span>
        )}

        {/* Animated SVG Mascot Character */}
        <div className="relative w-11 h-11 flex items-center justify-center coach-float">
          <svg viewBox="0 0 64 64" className="w-11 h-11 overflow-visible select-none">
            <defs>
              <linearGradient id="pickGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor={goalDone ? '#fbbf24' : '#34d399'} />
                <stop offset="100%" stopColor={goalDone ? '#f59e0b' : '#0ea5e9'} />
              </linearGradient>
            </defs>

            {/* Floating music sparkle notes */}
            <text x="54" y="14" fontSize="11" fill="#7dd3fc" className="coach-note-float">
              ♪
            </text>

            {/* Headphones band */}
            <path
              d="M 11 30 A 21 21 0 0 1 53 30"
              fill="none"
              stroke="#e2e8f0"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <rect x="6" y="25" width="7" height="13" rx="3.5" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.5" />
            <rect x="51" y="25" width="7" height="13" rx="3.5" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.5" />

            {/* Friendly Guitar Pick Body */}
            <path
              d="M 32 11 C 46 11 52 21 50 33 C 48 45 38 56 32 58 C 26 56 16 45 14 33 C 12 21 18 11 32 11 Z"
              fill="url(#pickGrad)"
              stroke="#ffffff"
              strokeWidth="2"
            />

            {/* Animated Blinking Eyes */}
            <g className="coach-blink">
              <circle cx="25" cy="30" r="3.2" fill="#020617" />
              <circle cx="39" cy="30" r="3.2" fill="#020617" />
              <circle cx="26" cy="29" r="1.1" fill="#ffffff" />
              <circle cx="40" cy="29" r="1.1" fill="#ffffff" />
            </g>

            {/* Rosy cheeks */}
            <ellipse cx="20" cy="35" rx="2.6" ry="1.5" fill="rgba(244,63,94,0.35)" />
            <ellipse cx="44" cy="35" rx="2.6" ry="1.5" fill="rgba(244,63,94,0.35)" />

            {/* Expressive Smile */}
            {activeMsg.mood === 'cheer' ? (
              <path
                d="M 25 37 Q 32 45 39 37 Z"
                fill="#020617"
              />
            ) : (
              <path
                d="M 25 38 Q 32 43 39 38"
                fill="none"
                stroke="#020617"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            )}
          </svg>
        </div>

        <div className="text-left hidden sm:block">
          <div className="text-xs font-black text-white leading-tight flex items-center gap-1">
            {goalDone ? (
              <>
                <Trophy className="w-3 h-3 text-amber-400" />
                Цель закрыта!
              </>
            ) : reminderBadge ? (
              'Пора на 10 мин!'
            ) : (
              'Помощник'
            )}
          </div>
          <div className="text-[10px] text-emerald-300 font-semibold flex items-center gap-1">
            <MessageCircle className="w-2.5 h-2.5" />
            {todayMinutes}/{goalMinutes} мин • {stats?.streakDays ?? 0}🔥
          </div>
        </div>
      </button>
    </div>
  );
};
