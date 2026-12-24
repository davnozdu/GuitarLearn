import type { Lesson, NoteStep } from '../../../shared/types';

function buildSpiderSteps(
  strings: (1 | 2 | 3 | 4 | 5 | 6)[],
  pattern: (1 | 2 | 3 | 4)[],
  baseFret = 1
): NoteStep[] {
  const steps: NoteStep[] = [];
  for (const s of strings) {
    for (const f of pattern) {
      steps.push({
        string: s,
        fret: baseFret + f - 1,
        finger: f,
      });
    }
  }
  return steps;
}

export const SPEED_DRILLS: Lesson[] = [
  {
    id: 'spider-full-6',
    title: '«Паучок» классический (1-2-3-4)',
    subtitle: 'Базовое упражнение на скорость и координацию по всем 6 струнам',
    category: 'speed',
    difficulty: 'beginner',
    bpm: 64,
    description:
      'Главное упражнение всех гитаристов мира. Проходите 1-2-3-4 от 6-й струны до 1-й. Включите «Авторазгон BPM», и тренажёр будет автоматически повышать темп на +4 BPM после каждого чистого круга!',
    tips: [
      'Держите пальцы как можно ближе к струнам — не задирайте их вверх.',
      'Правой рукой чередуйте удары вниз-вверх (переменный штрих).',
      'Ставьте цель играть максимально ровно в клик, а не просто быстрее.',
    ],
    steps: buildSpiderSteps([6, 5, 4, 3, 2, 1], [1, 2, 3, 4], 1),
  },
  {
    id: 'spider-reverse-4321',
    title: '«Обратный паучок» (4-3-2-1)',
    subtitle: 'Укрепление мизинца (4) и безымянного (3) пальцев',
    category: 'speed',
    difficulty: 'beginner',
    bpm: 60,
    description:
      'Начинаем каждый проход с мизинца! Отлично развивает слабые пальцы и убирает «зажатость» кисти.',
    tips: [
      'Перед первой нотой на струне поставьте сразу все 4 пальца, затем по очереди снимайте 4 → 3 → 2 → 1.',
      'Следите за чистотой ноты на 4-м ладу (мизинец часто недожимает).',
    ],
    steps: buildSpiderSteps([1, 2, 3, 4, 5, 6], [4, 3, 2, 1], 1),
  },
  {
    id: 'spider-checker-1324',
    title: '«Шахматный паучок» (1-3-2-4)',
    subtitle: 'Независимость пальцев и точность попадания по ладам',
    category: 'speed',
    difficulty: 'easy',
    bpm: 60,
    description:
      'Сложный, но суперэффективный рисунок 1-3-2-4: мозг учится управлять безымянным и средним пальцами независимо друг от друга.',
    tips: [
      'Начинайте медленно (55–60 BPM) — здесь важнее чистота перестановки.',
      'Попробуйте перенести это же упражнение на 5-й лад, когда освоите на 1-м.',
    ],
    steps: buildSpiderSteps([6, 5, 4, 3, 2, 1], [1, 3, 2, 4], 1),
  },
  {
    id: 'stretch-124',
    title: '«Растяжка» (1-2-4 на 5–8 ладах)',
    subtitle: 'Подготовка кисти к широким гаммам и аккордам баррэ',
    category: 'speed',
    difficulty: 'easy',
    bpm: 64,
    description:
      'Упражнение на средних ладах (5–8), где лады чуть уже — комфортно и безопасно развивает растяжку между средним и мизинцем.',
    tips: [
      'Опустите большой палец чуть ниже по центру задней стороны грифа — так растяжка даётся в 2 раза легче.',
      'Не напрягайте плечо и запястье.',
    ],
    steps: [
      { string: 6, fret: 5, finger: 1 },
      { string: 6, fret: 6, finger: 2 },
      { string: 6, fret: 8, finger: 4 },
      { string: 5, fret: 5, finger: 1 },
      { string: 5, fret: 6, finger: 2 },
      { string: 5, fret: 8, finger: 4 },
      { string: 4, fret: 5, finger: 1 },
      { string: 4, fret: 6, finger: 2 },
      { string: 4, fret: 8, finger: 4 },
      { string: 3, fret: 5, finger: 1 },
      { string: 3, fret: 6, finger: 2 },
      { string: 3, fret: 8, finger: 4 },
      { string: 2, fret: 5, finger: 1 },
      { string: 2, fret: 6, finger: 2 },
      { string: 2, fret: 8, finger: 4 },
      { string: 1, fret: 5, finger: 1 },
      { string: 1, fret: 6, finger: 2 },
      { string: 1, fret: 8, finger: 4 },
    ],
  },
  {
    id: 'speed-pendulum',
    title: '«Скоростной маятник» (1-2-3-4-3-2)',
    subtitle: 'Разгон скорости переменного штриха на 1-й и 2-й струнах',
    category: 'speed',
    difficulty: 'easy',
    bpm: 76,
    description:
      'Беспрерывное движение туда-обратно на 5–8 ладах. Идеально для тренировки выносливости и плавного разгона темпа до 100+ BPM.',
    tips: [
      'Движения правой руки (медиатора или пальцев) должны быть минимальной амплитуды.',
      'Не ускоряйтесь на «удобных» нотах — держите ровный пульс.',
    ],
    steps: [
      { string: 1, fret: 5, finger: 1 },
      { string: 1, fret: 6, finger: 2 },
      { string: 1, fret: 7, finger: 3 },
      { string: 1, fret: 8, finger: 4 },
      { string: 1, fret: 7, finger: 3 },
      { string: 1, fret: 6, finger: 2 },
      { string: 2, fret: 5, finger: 1 },
      { string: 2, fret: 6, finger: 2 },
      { string: 2, fret: 7, finger: 3 },
      { string: 2, fret: 8, finger: 4 },
      { string: 2, fret: 7, finger: 3 },
      { string: 2, fret: 6, finger: 2 },
    ],
  },
  {
    id: 'string-skipping',
    title: '«Перескок через струну» (String Skipping)',
    subtitle: 'Точность правой руки и ориентация без подглядывания',
    category: 'speed',
    difficulty: 'intermediate',
    bpm: 64,
    description:
      'Тренирует правую руку безошибочно находить нужную струну при скачках (6→4→5→3→4→2→3→1). Отлично помогает для арпеджио и риффов.',
    tips: [
      'Старайтесь смотреть на экран, а не на правую руку — развивайте мышечную память.',
      'Используйте открытые струны или 2-й лад, следя, чтобы не задевать промежуточную струну.',
    ],
    steps: [
      { string: 6, fret: 0, finger: 0 },
      { string: 4, fret: 0, finger: 0 },
      { string: 5, fret: 0, finger: 0 },
      { string: 3, fret: 0, finger: 0 },
      { string: 4, fret: 2, finger: 2 },
      { string: 2, fret: 0, finger: 0 },
      { string: 3, fret: 2, finger: 2 },
      { string: 1, fret: 0, finger: 0 },
      { string: 2, fret: 1, finger: 1 },
      { string: 4, fret: 2, finger: 2 },
      { string: 3, fret: 0, finger: 0 },
      { string: 5, fret: 0, finger: 0 },
    ],
  },
];

export const BUILTIN_LESSONS: Lesson[] = [
  {
    id: 'open-strings',
    title: 'Урок 1: Открытые струны',
    subtitle: 'Знакомство с 6 струнами без зажатия ладов',
    category: 'basics',
    difficulty: 'beginner',
    bpm: 64,
    description:
      'Сыграйте по очереди каждую открытую струну от самой толстой (6-й) к самой тонкой (1-й) и обратно. Левая рука отдыхает — учимся точно попадать правой рукой.',
    tips: [
      '6-я струна — самая толстая (сверху, ближе к вам), 1-я — самая тонкая (внизу).',
      'Дёргайте струну уверенно, но не слишком резко, чтобы она не билась о лады.',
      'Если нота не засчитывается — сначала проверьте строй в разделе «Тюнер».',
    ],
    steps: [
      { string: 6, fret: 0, finger: 0, label: '6-я (Ми)' },
      { string: 5, fret: 0, finger: 0, label: '5-я (Ля)' },
      { string: 4, fret: 0, finger: 0, label: '4-я (Ре)' },
      { string: 3, fret: 0, finger: 0, label: '3-я (Соль)' },
      { string: 2, fret: 0, finger: 0, label: '2-я (Си)' },
      { string: 1, fret: 0, finger: 0, label: '1-я (Ми)' },
      { string: 2, fret: 0, finger: 0, label: '2-я (Си)' },
      { string: 3, fret: 0, finger: 0, label: '3-я (Соль)' },
      { string: 4, fret: 0, finger: 0, label: '4-я (Ре)' },
      { string: 5, fret: 0, finger: 0, label: '5-я (Ля)' },
      { string: 6, fret: 0, finger: 0, label: '6-я (Ми)' },
    ],
  },
  {
    id: 'first-notes-e1',
    title: 'Урок 2: Первые ноты на 1-й струне',
    subtitle: 'Правило «1 палец = 1 лад» (E, F, G)',
    category: 'basics',
    difficulty: 'beginner',
    bpm: 68,
    description:
      'Учимся чисто зажимать струну подушечкой пальца прямо перед металлическим порожком лада. Используем указательный (1) на 1-м ладу и безымянный (3) на 3-м ладу.',
    tips: [
      'Ставьте палец максимально близко к металлическому порожку справа, но не на сам порожек.',
      'Большой палец левой руки упирается в середину обратной стороны грифа.',
      'Если слышите дребезг — чуть сильнее прижмите струну кончиком пальца.',
    ],
    steps: [
      { string: 1, fret: 0, finger: 0, label: 'E4' },
      { string: 1, fret: 1, finger: 1, label: 'F4' },
      { string: 1, fret: 3, finger: 3, label: 'G4' },
      { string: 1, fret: 1, finger: 1, label: 'F4' },
      { string: 1, fret: 0, finger: 0, label: 'E4' },
      { string: 1, fret: 3, finger: 3, label: 'G4' },
      { string: 1, fret: 1, finger: 1, label: 'F4' },
      { string: 1, fret: 0, finger: 0, label: 'E4' },
    ],
  },
  {
    id: 'spider-1234',
    title: 'Разминка «Паучок» (короткая, 3 струны)',
    subtitle: 'Быстрая разминка всех 4 пальцев перед уроком',
    category: 'warmup',
    difficulty: 'beginner',
    bpm: 66,
    description:
      'Укороченный вариант классического «Паучка» на басовых струнах (6–4). Полные упражнения на скорость и авторазгон темпа — во вкладке «Скорость».',
    tips: [
      'Не отрывайте предыдущие пальцы сразу — старайтесь держать их близко к струнам.',
      'Мизинец (4) самый слабый — не торопитесь, добивайтесь чистого звука без дребезга.',
    ],
    steps: buildSpiderSteps([6, 5, 4], [1, 2, 3, 4], 1),
  },
  {
    id: 'ode-to-joy',
    title: 'Мелодия: «Ода к радости» (Бетховен)',
    subtitle: 'Первая узнаваемая мелодия на 1-й и 2-й струнах',
    category: 'melody',
    difficulty: 'beginner',
    bpm: 76,
    description:
      'Знаменитая мелодия, которую можно сыграть уже в первый день! Задействованы всего две тонкие струны (1-я и 2-я) в первой позиции.',
    tips: [
      '1-й лад — указательный палец (1), 3-й лад — безымянный (3).',
      'Старайтесь, чтобы ноты плавно перетекали одна в другую без пауз.',
    ],
    steps: [
      { string: 1, fret: 0, finger: 0 },
      { string: 1, fret: 0, finger: 0 },
      { string: 1, fret: 1, finger: 1 },
      { string: 1, fret: 3, finger: 3 },
      { string: 1, fret: 3, finger: 3 },
      { string: 1, fret: 1, finger: 1 },
      { string: 1, fret: 0, finger: 0 },
      { string: 2, fret: 3, finger: 3 },
      { string: 2, fret: 1, finger: 1 },
      { string: 2, fret: 1, finger: 1 },
      { string: 2, fret: 3, finger: 3 },
      { string: 1, fret: 0, finger: 0 },
      { string: 1, fret: 0, finger: 0 },
      { string: 2, fret: 3, finger: 3 },
      { string: 2, fret: 3, finger: 3 },
    ],
  },
  {
    id: 'smoke-riff',
    title: 'Классический рок-рифф (одноголосный)',
    subtitle: 'Ритмичный рифф на 4-й струне',
    category: 'melody',
    difficulty: 'beginner',
    bpm: 84,
    description:
      'Легендарный узнаваемый мотив в упрощённом одноголосном варианте на 4-й струне — отлично тренирует переходы по ладам 0–3–5–6.',
    tips: [
      'Сначала пройдите в «Режиме ожидания», затем переключитесь на метроном.',
      'На 5-й и 6-й лад удобно сдвинуть всю кисть чуть правее.',
    ],
    steps: [
      { string: 4, fret: 0, finger: 0 },
      { string: 4, fret: 3, finger: 1 },
      { string: 4, fret: 5, finger: 3 },
      { string: 4, fret: 0, finger: 0 },
      { string: 4, fret: 3, finger: 1 },
      { string: 4, fret: 6, finger: 4 },
      { string: 4, fret: 5, finger: 3 },
      { string: 4, fret: 0, finger: 0 },
      { string: 4, fret: 3, finger: 1 },
      { string: 4, fret: 5, finger: 3 },
      { string: 4, fret: 3, finger: 1 },
      { string: 4, fret: 0, finger: 0 },
    ],
  },
  {
    id: 'scale-c-major',
    title: 'Гамма: До мажор (C Major)',
    subtitle: 'Базовая мажорная гамма в открытой позиции (1 октава)',
    category: 'scale',
    difficulty: 'beginner',
    bpm: 72,
    description:
      'Главная гамма музыки: До–Ре–Ми–Фа–Соль–Ля–Си–До вверх и вниз. Развивает ориентирование на грифе и музыкальный слух.',
    tips: [
      'Проговаривайте названия нот про себя: C – D – E – F – G – A – B – C.',
      'Указательный палец отвечает за 1-й лад, средний за 2-й, безымянный за 3-й.',
    ],
    steps: [
      { string: 5, fret: 3, finger: 3, label: 'До (C)' },
      { string: 4, fret: 0, finger: 0, label: 'Ре (D)' },
      { string: 4, fret: 2, finger: 2, label: 'Ми (E)' },
      { string: 4, fret: 3, finger: 3, label: 'Фа (F)' },
      { string: 3, fret: 0, finger: 0, label: 'Соль (G)' },
      { string: 3, fret: 2, finger: 2, label: 'Ля (A)' },
      { string: 2, fret: 0, finger: 0, label: 'Си (B)' },
      { string: 2, fret: 1, finger: 1, label: 'До (C)' },
      { string: 2, fret: 0, finger: 0, label: 'Си (B)' },
      { string: 3, fret: 2, finger: 2, label: 'Ля (A)' },
      { string: 3, fret: 0, finger: 0, label: 'Соль (G)' },
      { string: 4, fret: 3, finger: 3, label: 'Фа (F)' },
      { string: 4, fret: 2, finger: 2, label: 'Ми (E)' },
      { string: 4, fret: 0, finger: 0, label: 'Ре (D)' },
      { string: 5, fret: 3, finger: 3, label: 'До (C)' },
    ],
  },
  {
    id: 'scale-a-minor-pentatonic',
    title: 'Гамма: Ля минор пентатоника (1-й бокс)',
    subtitle: 'Самая популярная гитарная гамма для соло и импровизации',
    category: 'scale',
    difficulty: 'easy',
    bpm: 76,
    description:
      'Пятиступенная минорная гамма на 5–8 ладах. Звучит музыкально практически в любой комбинации нот — фундамент для рока, блюза и поп-музыки.',
    tips: [
      'Указательный палец (1) всегда стоит на 5-м ладу.',
      'На 7-м ладу используйте безымянный (3), на 8-м — мизинец (4).',
    ],
    steps: [
      { string: 6, fret: 5, finger: 1, label: 'A (Тоника)' },
      { string: 6, fret: 8, finger: 4, label: 'C' },
      { string: 5, fret: 5, finger: 1, label: 'D' },
      { string: 5, fret: 7, finger: 3, label: 'E' },
      { string: 4, fret: 5, finger: 1, label: 'G' },
      { string: 4, fret: 7, finger: 3, label: 'A (Тоника)' },
      { string: 3, fret: 5, finger: 1, label: 'C' },
      { string: 3, fret: 7, finger: 3, label: 'D' },
      { string: 2, fret: 5, finger: 1, label: 'E' },
      { string: 2, fret: 8, finger: 4, label: 'G' },
      { string: 1, fret: 5, finger: 1, label: 'A (Тоника)' },
      { string: 1, fret: 8, finger: 4, label: 'C' },
    ],
  },
  {
    id: 'chord-em-arpeggio',
    title: 'Аккорд Em (Ми минор) — проверка перебором',
    subtitle: 'Самый первый аккорд: проверяем чистоту каждой струны',
    category: 'chords',
    difficulty: 'beginner',
    bpm: 64,
    description:
      'Поставьте сразу оба пальца в аккорд Em (средний на 2-й лад 5-й струны, безымянный на 2-й лад 4-й струны) и проиграйте все 6 струн по очереди — так вы убедитесь, что ни одна струна не заглушена!',
    tips: [
      'Держите пальцы «домиком» (округлыми), чтобы они не касались соседней 3-й открытой струны.',
      'Не отпускайте аккорд во время перебора от 6-й до 1-й струны.',
    ],
    steps: [
      { string: 6, fret: 0, finger: 0, label: 'Em: 6-я (откр.)' },
      { string: 5, fret: 2, finger: 2, label: 'Em: 5-я (2 палец)' },
      { string: 4, fret: 2, finger: 3, label: 'Em: 4-я (3 палец)' },
      { string: 3, fret: 0, finger: 0, label: 'Em: 3-я (откр.)' },
      { string: 2, fret: 0, finger: 0, label: 'Em: 2-я (откр.)' },
      { string: 1, fret: 0, finger: 0, label: 'Em: 1-я (откр.)' },
    ],
  },
  {
    id: 'chord-am-arpeggio',
    title: 'Аккорд Am (Ля минор) — проверка перебором',
    subtitle: 'Главный минорный аккорд на 5 струнах',
    category: 'chords',
    difficulty: 'beginner',
    bpm: 64,
    description:
      'Зажмите аккорд Am: указательный (1) на 1-м ладу 2-й струны, средний (2) на 2-м ладу 4-й струны, безымянный (3) на 2-м ладу 3-й струны. Играем с 5-й по 1-ю струну.',
    tips: [
      '6-я струна в аккорде Am не играется.',
      'Следите, чтобы указательный палец (1) не глушил тонкую 1-ю открытую струну.',
    ],
    steps: [
      { string: 5, fret: 0, finger: 0, label: 'Am: 5-я (откр.)' },
      { string: 4, fret: 2, finger: 2, label: 'Am: 4-я (2 палец)' },
      { string: 3, fret: 2, finger: 3, label: 'Am: 3-я (3 палец)' },
      { string: 2, fret: 1, finger: 1, label: 'Am: 2-я (1 палец)' },
      { string: 1, fret: 0, finger: 0, label: 'Am: 1-я (откр.)' },
    ],
  },
];

export const SCALE_OVERLAYS: {
  id: string;
  name: string;
  pitchClasses: number[];
  root: number;
}[] = [
  { id: 'none', name: 'Без подсветки гаммы', pitchClasses: [], root: -1 },
  { id: 'c-major', name: 'До мажор (C Major)', pitchClasses: [0, 2, 4, 5, 7, 9, 11], root: 0 },
  { id: 'a-minor-pent', name: 'Ля минор пентатоника (Am)', pitchClasses: [9, 0, 2, 4, 7], root: 9 },
  { id: 'e-minor-pent', name: 'Ми минор пентатоника (Em)', pitchClasses: [4, 7, 9, 11, 2], root: 4 },
  { id: 'g-major', name: 'Соль мажор (G Major)', pitchClasses: [7, 9, 11, 0, 2, 4, 6], root: 7 },
];
