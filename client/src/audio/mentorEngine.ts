import type { Lesson, NoteStep, ProgressStats } from '../../../shared/types';
import { fretToNoteName, type FretPosition } from './musicTheory';
import type { PitchFrame } from './pitchEngine';

export interface LiveMentorFeedback {
  tone: 'neutral' | 'good' | 'warn' | 'error';
  headline: string;
  detail: string;
}

/**
 * Real-time guitar coach analyzing exact pitch, cents, clarity/buzz,
 * and finger-placement mistakes as you play.
 */
export function evaluateLiveMentorFeedback(params: {
  active: boolean;
  frame: PitchFrame;
  targetStep: NoteStep | null;
  detectedPosition: FretPosition | null;
  centsToTarget: number | null;
  isMatched: boolean;
  toleranceCents: number;
  lastTimingDeltaMs?: number | null;
}): LiveMentorFeedback {
  const {
    active,
    frame,
    targetStep,
    detectedPosition,
    centsToTarget,
    isMatched,
    toleranceCents,
    lastTimingDeltaMs,
  } = params;

  if (!targetStep) {
    return {
      tone: 'neutral',
      headline: 'Готово к занятию',
      detail: 'Выберите упражнение и нажмите «Начать».',
    };
  }

  const targetNote = fretToNoteName(targetStep.string, targetStep.fret);

  if (!active) {
    return {
      tone: 'neutral',
      headline: `Цель: струна ${targetStep.string}, ${
        targetStep.fret === 0 ? 'открытая' : `${targetStep.fret}-й лад`
      } (${targetNote})`,
      detail: 'Нажмите «Начать урок» или кликните по ладу на грифе, чтобы послушать эталон.',
    };
  }

  if (isMatched) {
    if (lastTimingDeltaMs !== undefined && lastTimingDeltaMs !== null && Math.abs(lastTimingDeltaMs) > 90) {
      return {
        tone: 'good',
        headline: 'Нота чистая!',
        detail:
          lastTimingDeltaMs < 0
            ? `Но чуть спешите (${Math.round(Math.abs(lastTimingDeltaMs))} мс раньше доли) — слушайте клик.`
            : `Но чуть запаздываете (+${Math.round(lastTimingDeltaMs)} мс) — готовьте палец заранее.`,
      };
    }
    return {
      tone: 'good',
      headline: 'Чистое попадание!',
      detail: 'Ровный звук без дребезга — отлично держите позицию.',
    };
  }

  if (frame.buzzing) {
    return {
      tone: 'warn',
      headline: 'Струна дребезжит или глушится',
      detail:
        targetStep.fret === 0
          ? 'Проверьте, что левая рука случайно не касается открытой струны.'
          : `Сдвиньте ${targetStep.finger}-й палец ближе к правому металлическому порожку ${targetStep.fret}-го лада и прижимайте подушечкой кончика.`,
    };
  }

  if (!frame.active || frame.midi === null || centsToTarget === null) {
    return {
      tone: 'neutral',
      headline: `Слушаю: сыграйте ${targetNote}`,
      detail:
        targetStep.fret === 0
          ? `Дёрните открытую ${targetStep.string}-ю струну.`
          : `Зажмите ${targetStep.fret}-й лад на ${targetStep.string}-й струне (${targetStep.finger}-й палец).`,
    };
  }

  // Same note pitch class, but out of tune (> tolerance)
  if (Math.abs(centsToTarget) <= 65) {
    if (centsToTarget > toleranceCents) {
      return {
        tone: 'warn',
        headline: `Звучит выше на +${centsToTarget} центов`,
        detail:
          targetStep.fret > 0
            ? 'Похоже, вы слишком сильно давите на струну или невольно подтягиваете её вниз. Чуть расслабьте хват.'
            : 'Открытая струна звучит выше строя — проверьте её в разделе «Тюнер».',
      };
    }
    if (centsToTarget < -toleranceCents) {
      return {
        tone: 'warn',
        headline: `Звучит ниже на ${centsToTarget} центов`,
        detail:
          targetStep.fret > 0
            ? 'Прижмите струну увереннее ближе к порожку лада или проверьте строй струны.'
            : 'Открытая струна немного спустила — подтяните колок в «Тюнере».',
      };
    }
  }

  // Off by exactly 1 semitone -> likely adjacent fret mistake!
  if (Math.abs(centsToTarget) >= 70 && Math.abs(centsToTarget) <= 135) {
    const dir = centsToTarget > 0 ? 'выше на 1 лад' : 'ниже на 1 лад';
    const fix =
      centsToTarget > 0
        ? `сдвиньте палец на 1 лад левее (на ${targetStep.fret}-й)`
        : `сдвиньте палец на 1 лад правее (на ${targetStep.fret}-й)`;
    return {
      tone: 'error',
      headline: `Промах на 1 лад (${frame.noteName} вместо ${targetNote})`,
      detail: `Вы звучите ${dir} — ${fix}.`,
    };
  }

  // Wrong string detection
  if (detectedPosition && detectedPosition.string !== targetStep.string) {
    return {
      tone: 'error',
      headline: `Другая струна: звучит ${frame.noteName} вместо ${targetNote}`,
      detail: `Похоже, дёрнули ${detectedPosition.string}-ю струну — нужна ${targetStep.string}-я струна, ${
        targetStep.fret === 0 ? 'открытая' : `${targetStep.fret}-й лад`
      }.`,
    };
  }

  return {
    tone: 'error',
    headline: `Звучит ${frame.noteName}, нужна нота ${targetNote}`,
    detail:
      centsToTarget < 0
        ? 'Сыграйте ноту выше по звучанию.'
        : 'Сыграйте ноту ниже по звучанию.',
  };
}

export interface MentorDailyTask {
  step: string;
  title: string;
  reason: string;
  actionTab: 'tuner' | 'lessons' | 'speed' | 'chords';
  lessonId?: string;
}

/**
 * Generates a personalized 3-step training plan from SQLite progress history
 */
export function buildDailyMentorPlan(
  stats: ProgressStats | null,
  lessons: Lesson[]
): MentorDailyTask[] {
  const plan: MentorDailyTask[] = [];
  const completed = new Set(stats?.completedLessonIds ?? []);

  // 1. Always recommend warmup / speed drill
  const spiderBpm = stats?.bestBpmByLesson?.['spider-full-6'] ?? stats?.bestBpmByLesson?.['spider-1234'] ?? 0;
  plan.push({
    step: '1. Разминка (3 мин)',
    title: spiderBpm > 0 ? `«Паучок» с авторазгоном (рекорд: ${spiderBpm} BPM)` : '«Паучок» (1-2-3-4) для разогрева пальцев',
    reason:
      spiderBpm > 0
        ? `Попробуйте чисто пройти 2 цикла и поднять рекорд до ${spiderBpm + 4} BPM.`
        : 'Разогреет пальцы и укрепит мизинец перед основной частью.',
    actionTab: 'speed',
    lessonId: 'spider-1234',
  });

  // 2. Next uncompleted lesson in curriculum
  const nextLesson = lessons.find((l) => !completed.has(l.id) && !l.isCustom) ?? lessons[0];
  if (nextLesson) {
    plan.push({
      step: '2. Основной урок (5 мин)',
      title: nextLesson.title,
      reason:
        stats && stats.topProblemNotes.length > 0
          ? `Особое внимание на ${stats.topProblemNotes[0].noteName} (струна ${stats.topProblemNotes[0].string}, лад ${stats.topProblemNotes[0].fret}) — там чаще всего падала чистота.`
          : 'Следующий шаг в вашей программе обучения.',
      actionTab: 'lessons',
      lessonId: nextLesson.id,
    });
  }

  // 3. Chord strumming / switching practice
  plan.push({
    step: '3. Аккорды и ритм (3 мин)',
    title: 'Смена аккордов Em ↔ Am → C → G (боем)',
    reason: 'Тренажёр по хромаграмме в реальном времени проверит чистоту вашего боя и скорость перестановки.',
    actionTab: 'chords',
  });

  return plan;
}
