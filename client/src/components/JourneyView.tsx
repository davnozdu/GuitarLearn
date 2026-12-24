import React, { useEffect, useMemo, useState } from 'react';
import {
  Star,
  Play,
  CheckCircle2,
  Clock,
  Sparkles,
  BookOpen,
  Flame,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Trophy,
  RotateCcw,
} from 'lucide-react';
import type { ProgressStats, UserSettings } from '../../../shared/types';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';

interface JourneyViewProps {
  stats: ProgressStats | null;
  settings: UserSettings;
  quick10Trigger?: number;
  onOpenLesson: (lessonId: string) => void;
  onNavigateTab: (
    tab: 'lessons' | 'notes' | 'speed' | 'chords' | 'ear' | 'arcade' | 'tuner'
  ) => void;
  onOpenTuneWizard: () => void;
}

interface JourneyNode {
  day: number;
  title: string;
  subtitle: string;
  duration: string;
  badge: string;
  /** Either opens a specific lessonId or switches to a dedicated trainer tab */
  lessonId?: string;
  tab?: 'notes' | 'speed' | 'chords' | 'ear' | 'arcade';
  completionKey: string;
}

const JOURNEY_STEPS: JourneyNode[] = [
  {
    day: 1,
    title: '6 открытых струн и первый звук',
    subtitle: 'Знакомимся со струнами 6 → 1 и учимся извлекать чистую ноту без дребезга.',
    duration: '4 мин',
    badge: 'Старт',
    lessonId: 'open-strings',
    completionKey: 'open-strings',
  },
  {
    day: 2,
    title: 'Первые лады и 4 пальца',
    subtitle: 'Учимся ставить указательный, средний, безымянный и мизинец на 1-й струне.',
    duration: '5 мин',
    badge: 'База',
    lessonId: 'first-frets-e1',
    completionKey: 'first-frets-e1',
  },
  {
    day: 3,
    title: 'Первая настоящая мелодия: Кузнечик',
    subtitle: 'Узнаваемая с первых секунд мелодия — играется легко на 1-й струне!',
    duration: '5 мин',
    badge: 'Песня',
    lessonId: 'song-kuznechik',
    completionKey: 'song-kuznechik',
  },
  {
    day: 4,
    title: 'Твой первый аккорд Em (2 пальца!)',
    subtitle: 'Зажми всего 2 струны и ударь по всем 6 — сразу зазвучит как настоящая песня.',
    duration: '5 мин',
    badge: 'Аккорды',
    tab: 'chords',
    completionKey: 'prog-em-am',
  },
  {
    day: 5,
    title: 'Тренажёр нот: запоминаем 1-ю позицию',
    subtitle: 'Поиграем в угадайку с микрофоном и познакомимся со скрипичным ключом.',
    duration: '5 мин',
    badge: 'Ноты',
    tab: 'notes',
    completionKey: 'note-trainer-find-pos1_nat',
  },
  {
    day: 6,
    title: 'Разминка «Паук 1–2–3–4»',
    subtitle: 'Главное упражнение всех гитаристов для растяжки и независимости пальцев.',
    duration: '4 мин',
    badge: 'Техника',
    tab: 'speed',
    completionKey: 'spider-1234',
  },
  {
    day: 7,
    title: 'Ода к радости (Бетховен)',
    subtitle: 'Классика, которая звучит торжественно и красиво уже на первой неделе!',
    duration: '6 мин',
    badge: 'Песня',
    lessonId: 'ode-to-joy',
    completionKey: 'ode-to-joy',
  },
  {
    day: 8,
    title: 'Аркада: Битва аккордов (60 секунд)',
    subtitle: 'Поставь личный рекорд по смене Em ↔ Am за 1 минуту!',
    duration: '3 мин',
    badge: 'Игра',
    tab: 'arcade',
    completionKey: 'arcade-chords',
  },
  {
    day: 9,
    title: 'Простой красивый перебор (p–i–m–a)',
    subtitle: 'Учимся перебирать струны пальцами — основа сотен лирических песен.',
    duration: '6 мин',
    badge: 'Перебор',
    lessonId: 'classical-pima',
    completionKey: 'classical-pima',
  },
  {
    day: 10,
    title: 'Калинка / Во саду ли',
    subtitle: 'Бодрая народная мелодия с плавным переходом между 1-й и 2-й струнами.',
    duration: '6 мин',
    badge: 'Песня',
    lessonId: 'song-vo-sadu',
    completionKey: 'song-vo-sadu',
  },
  {
    day: 11,
    title: 'Тренировка слуха: найди ноту без подсказки',
    subtitle: 'Развиваем музыкальный слух — находим загаданную ноту на грифе.',
    duration: '4 мин',
    badge: 'Слух',
    tab: 'ear',
    completionKey: 'ear-training-open',
  },
  {
    day: 12,
    title: 'Гамма До мажор (C Major)',
    subtitle: 'Главная гамма музыки — открывает понимание всех песен и импровизации.',
    duration: '6 мин',
    badge: 'Гамма',
    lessonId: 'c-major-scale',
    completionKey: 'c-major-scale',
  },
  {
    day: 13,
    title: 'Jingle Bells / Happy Birthday',
    subtitle: 'Учим праздничный хит, который можно сразу сыграть друзьям и семье!',
    duration: '6 мин',
    badge: 'Хит',
    lessonId: 'song-happy-birthday',
    completionKey: 'song-happy-birthday',
  },
  {
    day: 14,
    title: 'Финал курса: Greensleeves / К Элизе',
    subtitle: 'Настоящая красивая классическая пьеса — ты официально играешь на гитаре!',
    duration: '8 мин',
    badge: 'Финал',
    lessonId: 'song-greensleeves',
    completionKey: 'song-greensleeves',
  },
];

const QUICK_10_BLOCKS: {
  id: string;
  mins: number;
  title: string;
  desc: string;
  action: 'tuner' | 'speed' | 'notes' | 'lessons';
}[] = [
  {
    id: 'q1',
    mins: 1,
    title: '1. Проверка строя (1 мин)',
    desc: 'Быстро пробежимся по 6 струнам, чтобы гитара звучала чисто.',
    action: 'tuner',
  },
  {
    id: 'q2',
    mins: 2,
    title: '2. Лёгкая разминка пальцев (2 мин)',
    desc: 'Спокойный «Паук» в комфортном темпе без напряжения кисти.',
    action: 'speed',
  },
  {
    id: 'q3',
    mins: 3,
    title: '3. Новая фишка: ноты или аккорды (3 мин)',
    desc: 'Короткий раунд на запоминание нот — 12 вопросов с микрофоном.',
    action: 'notes',
  },
  {
    id: 'q4',
    mins: 4,
    title: '4. Играем песню в удовольствие (4 мин)',
    desc: 'Включай любимую мелодию, барабанный грув и просто кайфуй!',
    action: 'lessons',
  },
];

export const JourneyView: React.FC<JourneyViewProps> = ({
  stats,
  settings,
  quick10Trigger = 0,
  onOpenLesson,
  onNavigateTab,
  onOpenTuneWizard,
}) => {
  const preset = INSTRUMENT_PRESETS[settings.guitarType];
  const [showBeginnerGuide, setShowBeginnerGuide] = useState<boolean>(
    (stats?.totalSessions ?? 0) === 0
  );
  const [quick10Active, setQuick10Active] = useState(false);
  const [quick10SecondsLeft, setQuick10SecondsLeft] = useState(600);
  const [quick10Checked, setQuick10Checked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (quick10Trigger > 0) {
      setQuick10Active(true);
      setQuick10SecondsLeft(600);
    }
  }, [quick10Trigger]);

  useEffect(() => {
    if (!quick10Active) return;
    const id = window.setInterval(() => {
      setQuick10SecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [quick10Active]);

  // Compute stars (0..3) per journey node from real saved sessions
  const starsByNode = useMemo(() => {
    const map: Record<string, number> = {};
    const completedSet = new Set(stats?.completedLessonIds ?? []);
    for (const node of JOURNEY_STEPS) {
      const matching = (stats?.recentSessions ?? []).filter(
        (s) =>
          s.lessonId === node.completionKey ||
          (node.tab === 'chords' && s.category === 'chords') ||
          (node.tab === 'arcade' && s.lessonId.startsWith('arcade-')) ||
          (node.tab === 'notes' && s.lessonId.startsWith('note-trainer-')) ||
          (node.tab === 'ear' && s.lessonId.startsWith('ear-training-'))
      );
      if (matching.length > 0) {
        const bestAcc = Math.max(...matching.map((m) => m.accuracy));
        map[node.completionKey] = bestAcc >= 90 ? 3 : bestAcc >= 78 ? 2 : 1;
      } else if (completedSet.has(node.completionKey)) {
        map[node.completionKey] = 2;
      } else {
        map[node.completionKey] = 0;
      }
    }
    return map;
  }, [stats]);

  const totalStars = Object.values(starsByNode).reduce((a, b) => a + b, 0);
  const maxStars = JOURNEY_STEPS.length * 3;
  const nextRecommendedIdx = JOURNEY_STEPS.findIndex(
    (n) => (starsByNode[n.completionKey] ?? 0) === 0
  );
  const activeStepIdx = nextRecommendedIdx === -1 ? JOURNEY_STEPS.length - 1 : nextRecommendedIdx;

  const launchNode = (node: JourneyNode) => {
    if (node.lessonId) {
      onOpenLesson(node.lessonId);
    } else if (node.tab) {
      onNavigateTab(node.tab);
    }
  };

  const minsFmt = `${Math.floor(quick10SecondsLeft / 60)}:${String(
    quick10SecondsLeft % 60
  ).padStart(2, '0')}`;

  return (
    <div className="space-y-5">
      {/* Hero Banner: Quick 10-Min Workout + Course Progress */}
      <div className="rounded-3xl border border-emerald-500/30 bg-gradient-to-br from-emerald-950/55 via-slate-900/90 to-sky-950/45 p-5 sm:p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-xl space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-0.5 text-[11px] font-bold text-emerald-300">
              <Sparkles className="w-3.5 h-3.5" />
              Курс «С нуля до первой песни» • {preset.shortLabel}
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Путь гитариста за 14 коротких шагов
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Не нужно думать, за что хвататься: идите шаг за шагом по 5–10 минут в день, собирайте звёзды ★ и сразу играйте живую музыку!
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="rounded-2xl border border-amber-400/30 bg-slate-950/75 px-4 py-2.5 text-center">
              <div className="flex items-center justify-center gap-1 text-lg font-black text-amber-300">
                <Star className="w-5 h-5 fill-amber-400 text-amber-400" />
                {totalStars} / {maxStars}
              </div>
              <div className="text-[10px] text-slate-400 font-semibold">Собрано звёзд</div>
            </div>

            <button
              onClick={() => {
                setQuick10Active((v) => !v);
                if (!quick10Active) setQuick10SecondsLeft(600);
              }}
              className="inline-flex items-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3 text-sm font-black text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/25 cursor-pointer"
            >
              <Clock className="w-4 h-4" />
              {quick10Active ? 'Скрыть 10-минутку' : 'Моя 10-минутка на сегодня'}
            </button>
          </div>
        </div>

        {/* Interactive 10-Minute Guided Session Drawer */}
        {quick10Active && (
          <div className="mt-5 rounded-2xl border border-emerald-400/35 bg-slate-950/85 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-amber-400" />
                <span className="text-sm font-bold text-white">
                  Умная 10-минутка (без усталости пальцев)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 font-mono text-sm font-black text-emerald-300">
                  ⏱ {minsFmt}
                </span>
                <button
                  onClick={() => {
                    setQuick10SecondsLeft(600);
                    setQuick10Checked({});
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white cursor-pointer"
                  title="Сбросить таймер"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {QUICK_10_BLOCKS.map((blk) => {
                const done = Boolean(quick10Checked[blk.id]);
                return (
                  <div
                    key={blk.id}
                    className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition ${
                      done
                        ? 'border-emerald-500/50 bg-emerald-500/10'
                        : 'border-slate-800 bg-slate-900/80'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-white">{blk.title}</span>
                        <input
                          type="checkbox"
                          checked={done}
                          onChange={(e) =>
                            setQuick10Checked((prev) => ({
                              ...prev,
                              [blk.id]: e.target.checked,
                            }))
                          }
                          className="h-4 w-4 accent-emerald-500 cursor-pointer shrink-0"
                        />
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">{blk.desc}</p>
                    </div>
                    <button
                      onClick={() => {
                        setQuick10Checked((prev) => ({ ...prev, [blk.id]: true }));
                        if (blk.action === 'tuner') onOpenTuneWizard();
                        else onNavigateTab(blk.action);
                      }}
                      className="w-full rounded-lg border border-emerald-500/35 bg-emerald-500/15 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                    >
                      Перейти →
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Visual "Complete Beginner Starter Guide" (5 Illustrated Cards) */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 overflow-hidden">
        <button
          onClick={() => setShowBeginnerGuide((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-800/40 transition cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <HelpCircle className="w-5 h-5 text-sky-400" />
            <div>
              <div className="text-sm font-bold text-white">
                Гид полного нуля: 5 секретов, чтобы струны не звенели и не болели руки
              </div>
              <div className="text-[11px] text-slate-400">
                Короткие наглядные шпаргалки перед первым уроком
              </div>
            </div>
          </div>
          {showBeginnerGuide ? (
            <ChevronUp className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {showBeginnerGuide && (
          <div className="px-5 pb-5 pt-2 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            {/* Card 1: Press right next to fret wire */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-2">
              <svg viewBox="0 0 140 54" className="w-full h-12 rounded-lg bg-slate-900">
                <rect x="20" y="6" width="3" height="42" fill="#94a3b8" />
                <rect x="112" y="6" width="3" height="42" fill="#e2e8f0" />
                <line x1="6" y1="27" x2="134" y2="27" stroke="#cbd5e1" strokeWidth="2.5" />
                <circle cx="56" cy="27" r="9" fill="rgba(244,63,94,0.35)" stroke="#fb7185" strokeWidth="1.5" />
                <text x="56" y="30" textAnchor="middle" fill="#fda4af" fontSize="10" fontWeight="900">✕</text>
                <circle cx="98" cy="27" r="10" fill="#10b981" stroke="#ffffff" strokeWidth="1.8" />
                <text x="98" y="31" textAnchor="middle" fill="#020617" fontSize="11" fontWeight="900">✓</text>
              </svg>
              <div className="font-bold text-emerald-300">1. Жми у самого порожка</div>
              <p className="text-slate-400 leading-relaxed">
                Ставь палец прямо рядом с правым металлическим порожком лада — тогда нота звучит чисто с минимальным усилием.
              </p>
            </div>

            {/* Card 2: Curved hammer fingers */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-2">
              <svg viewBox="0 0 140 54" className="w-full h-12 rounded-lg bg-slate-900">
                <rect x="10" y="38" width="120" height="8" rx="3" fill="#4b2f21" />
                <path d="M 35 40 Q 65 4 95 36" fill="none" stroke="#38bdf8" strokeWidth="6" strokeLinecap="round" />
                <circle cx="95" cy="36" r="4" fill="#34d399" />
              </svg>
              <div className="font-bold text-sky-300">2. Пальцы «молоточками»</div>
              <p className="text-slate-400 leading-relaxed">
                Округляй пальцы и зажимай самым кончиком подушечки, чтобы не глушить соседнюю нижнюю струну.
              </p>
            </div>

            {/* Card 3: Thumb behind neck */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-2">
              <svg viewBox="0 0 140 54" className="w-full h-12 rounded-lg bg-slate-900">
                <rect x="18" y="14" width="104" height="26" rx="6" fill="#2a170f" stroke="#64748b" />
                <rect x="62" y="18" width="16" height="24" rx="8" fill="#fbbf24" opacity="0.9" />
                <text x="70" y="33" textAnchor="middle" fill="#020617" fontSize="9" fontWeight="900">Б</text>
              </svg>
              <div className="font-bold text-amber-300">3. Большой палец сзади</div>
              <p className="text-slate-400 leading-relaxed">
                Держи большой палец по центру задней части грифа — как упор прищепки. Не зажимайте ладонь к грифу.
              </p>
            </div>

            {/* Card 4: Relaxed posture */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-2">
              <div className="h-12 rounded-lg bg-slate-900 flex items-center justify-center text-2xl">
                🎸
              </div>
              <div className="font-bold text-purple-300">4. Спина и плечи расслаблены</div>
              <p className="text-slate-400 leading-relaxed">
                Прижми корпус гитары к себе, гриф слегка приподнят вверх (~20°). Если плечо напряглось — выдохни и опусти его.
              </p>
            </div>

            {/* Card 5: Finger care */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-2">
              <div className="h-12 rounded-lg bg-slate-900 flex items-center justify-center text-2xl">
                ⏱️
              </div>
              <div className="font-bold text-rose-300">5. 10 минут лучше 2 часов</div>
              <p className="text-slate-400 leading-relaxed">
                В первую неделю подушечки пальцев привыкают — играй короткими сессиями по 10–15 мин каждый день, и через 10 дней боли не будет!
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 14-Step Visual Learning Path (Duolingo-inspired winding roadmap!) */}
      <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">
              Дорожная карта: 14 шагов с нуля
            </h2>
          </div>
          <span className="text-xs text-slate-400">
            Нажмите на любой шаг, чтобы начать прямо сейчас (доступны все уровни!)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {JOURNEY_STEPS.map((node, idx) => {
            const stars = starsByNode[node.completionKey] ?? 0;
            const isNext = idx === activeStepIdx;
            const isDone = stars > 0;

            return (
              <div
                key={node.day}
                className={`relative rounded-2xl border p-4 flex items-center justify-between gap-3 transition ${
                  isNext
                    ? 'border-emerald-400 bg-emerald-500/12 shadow-lg shadow-emerald-950/50 ring-1 ring-emerald-400/35'
                    : isDone
                      ? 'border-emerald-500/35 bg-slate-950/75 hover:border-emerald-400/60'
                      : 'border-slate-800 bg-slate-950/65 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  {/* Step circle badge */}
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-2xl font-black text-base shrink-0 ${
                      isDone
                        ? 'bg-emerald-500 text-slate-950'
                        : isNext
                          ? 'bg-gradient-to-br from-emerald-400 to-sky-400 text-slate-950'
                          : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {isDone ? <CheckCircle2 className="w-6 h-6" /> : node.day}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider rounded bg-slate-800 px-1.5 py-0.5 text-sky-300">
                        Шаг {node.day} • {node.badge}
                      </span>
                      <span className="text-[10px] text-slate-400">{node.duration}</span>
                      {isNext && (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          Рекомендуем сейчас
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-white mt-1 leading-snug">
                      {node.title}
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">
                      {node.subtitle}
                    </p>

                    {/* 3-Star rating */}
                    <div className="mt-2 flex items-center gap-1">
                      {[1, 2, 3].map((s) => (
                        <Star
                          key={s}
                          className={`w-3.5 h-3.5 ${
                            s <= stars
                              ? 'fill-amber-400 text-amber-400'
                              : 'text-slate-700'
                          }`}
                        />
                      ))}
                      {stars === 3 && (
                        <span className="ml-1 text-[10px] font-bold text-amber-300 inline-flex items-center gap-0.5">
                          <Trophy className="w-3 h-3" /> Мастер!
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => launchNode(node)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black transition cursor-pointer shrink-0 ${
                    isNext
                      ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-md shadow-emerald-500/25'
                      : 'border border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
                  }`}
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {isDone ? 'Ещё' : 'Старт'}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
