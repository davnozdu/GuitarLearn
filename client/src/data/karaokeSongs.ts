import type { ChordSong } from '../../../shared/types';

/**
 * Built-in public-domain Russian & international songs with lyrics + beginner chords
 * formatted in inline ChordPro notation ("[Am]Слово [Dm]дальше") for interactive Karaoke!
 */
export const BUILTIN_KARAOKE_SONGS: ChordSong[] = [
  {
    id: 'k-oi-moroz',
    title: 'Ой, мороз, мороз',
    artist: 'Русская народная',
    bpm: 76,
    capo: 0,
    strummingPattern: 'Вальс 3/4 (↓ ↓ ↑ ↓ ↑) или Шестёрка',
    isBuiltin: true,
    content: `[Am]Ой, мороз, мо[Dm]роз, не мо[E]розь ме[Am]ня,
[Am]Не морозь ме[Dm]ня, мо[G]его ко[C]ня.
[Dm]Не морозь ме[Am]ня, мо[E]его ко[Am]ня!

[Am]Моего ко[Dm]ня белог[E]риво[Am]го,
[Am]У меня же[Dm]на, ох, рев[G]нива[C]я.
[Dm]У меня же[Am]на, ох, рев[E]нива[Am]я!

[Am]У меня же[Dm]на, ох, кра[E]сави[Am]ца,
[Am]Ждёт меня до[Dm]мой, ждёт-пе[G]чали[C]тся.
[Dm]Ждёт меня до[Am]мой, ждёт-пе[E]чали[Am]тся!

[Am]Я вернусь до[Dm]мой на за[E]кате [Am]дня,
[Am]Обниму же[Dm]ну, напо[G]ю ко[C]ня.
[Dm]Обниму же[Am]ну, напо[E]ю ко[Am]ня!`,
  },
  {
    id: 'k-katyusha',
    title: 'Катюша',
    artist: 'М. Блантер / Народная классика',
    bpm: 88,
    capo: 0,
    strummingPattern: 'Четвёрка (↓ ↑ ✕ ↑) или Шестёрка',
    isBuiltin: true,
    content: `[Am]Расцветали яблони и [E]груши,
[E]Поплыли туманы над ре[Am]кой.
[C]Выходила [G]на берег Ка[C]тюша,
[Dm]На высокий [Am]берег, на кру[E]той! [Am]

[Am]Выходила, песню заво[E]дила
[E]Про степного сизого ор[Am]ла,
[C]Про того, ко[G]торого лю[C]била,
[Dm]Про того, чьи [Am]письма берег[E]ла! [Am]

[Am]Ой, ты песня, песенка де[E]вичья,
[E]Ты лети за ясным солнцем [Am]вслед,
[C]И бойцу на [G]дальнем погра[C]ничье
[Dm]От Катюши [Am]передай при[E]вет! [Am]`,
  },
  {
    id: 'k-kalinka',
    title: 'Калинка',
    artist: 'И. Ларионов (1860)',
    bpm: 96,
    capo: 0,
    strummingPattern: 'Бодрый бой (↓ ↑ ✕ ↑)',
    isBuiltin: true,
    content: `[Am]Калинка, ка[E]линка, ка[E]линка мо[Am]я!
[Am]В саду ягода ма[E]линка, ма[E]линка мо[Am]я!

[Am]Под сосною, под зе[Dm]лёною,
[G]Спать положите вы ме[C]ня!
[Dm]Ай-люли, лю[Am]ли, ай-лю[E]ли, лю[Am]ли,
[Dm]Спать положите [E]вы ме[Am]ня!

[Am]Калинка, ка[E]линка, ка[E]линка мо[Am]я!
[Am]В саду ягода ма[E]линка, ма[E]линка мо[Am]я!`,
  },
  {
    id: 'k-step',
    title: 'Степь да степь кругом',
    artist: 'Русская народная (1880-е)',
    bpm: 70,
    capo: 0,
    strummingPattern: 'Перебор или медленный бой ↓ ↓ ↑ ↓ ↑',
    isBuiltin: true,
    content: `[Em]Степь да степь кру[Am]гом,
[D]Путь далёк ле[G]жит.
[Em]В той степи глу[Am]хой
[Em]Замерзал ям[E]щик. [Em]

[Em]И, набравшись [Am]сил,
[D]Чуя смертный [G]час,
[Em]Он товари[Am]щу
[Em]Отдавал на[E]каз: [Em]

[Em]«Ты, товарищ [Am]мой,
[D]Не попомни [G]зла,
[Em]Здесь, в степи глу[Am]хой,
[Em]Схорони ме[E]ня...» [Em]`,
  },
  {
    id: 'k-ochi',
    title: 'Очи чёрные',
    artist: 'Старинный романс',
    bpm: 84,
    capo: 0,
    strummingPattern: 'Вальс 3/4 (↓ ↓ ↑ ↓ ↑)',
    isBuiltin: true,
    content: `[E]Очи чёрны[Am]е, очи страстны[Dm]е,
[G]Очи жгучи[C]е и прекрасны[E]е!
[E]Как люблю я [Am]вас, как боюсь я [Dm]вас!
[Am]Знать, увидел [E]вас я в недобрый [Am]час!

[E]Ох, недаром [Am]вы глубины тем[Dm]ней!
[G]Вижу траур [C]в вас по душе мо[E]ей,
[E]Вижу пламя [Am]в вас я победно[Dm]е:
[Am]Сожжено на [E]нём сердце бедно[Am]е!`,
  },
  {
    id: 'k-rising-sun',
    title: 'House of the Rising Sun',
    artist: 'Traditional Folk (The Animals)',
    bpm: 78,
    capo: 0,
    strummingPattern: 'Перебор 6/8 или Шестёрка',
    isBuiltin: true,
    content: `There [Am]is a [C]house in [D]New Or[Fmaj7]leans
They [Am]call the [C]Rising [E]Sun.
And it's [Am]been the [C]ruin of [D]many a poor [Fmaj7]boy
And [Am]God, I [E]know I'm [Am]one.

My [Am]mother [C]was a [D]tailor [Fmaj7]
She [Am]sewed my [C]new blue [E]jeans.
My [Am]father [C]was a [D]gamblin' [Fmaj7]man
Down [Am]in New [E]Or[Am]leans.`,
  },
  {
    id: 'k-amazing-grace',
    title: 'Amazing Grace',
    artist: 'Traditional Hymn (1779)',
    bpm: 72,
    capo: 0,
    strummingPattern: 'Вальс 3/4 (↓ ↓ ↑ ↓ ↑)',
    isBuiltin: true,
    content: `A[G]mazing grace! How [C]sweet the [G]sound
That saved a wretch like [D]me!
I [G]once was lost, but [C]now am [G]found;
Was [Em]blind, but [D]now I [G]see.

'Twas [G]grace that taught my [C]heart to [G]fear,
And grace my fears re[D]lieved;
How [G]precious did that [C]grace ap[G]pear
The [Em]hour I [D]first be[G]lieved!`,
  },
  {
    id: 'k-scarborough',
    title: 'Scarborough Fair',
    artist: 'English Traditional Ballad',
    bpm: 76,
    capo: 0,
    strummingPattern: 'Вальс 3/4 или мягкий перебор',
    isBuiltin: true,
    content: `[Am]Are you going to [G]Scarborough [Am]Fair?
[C]Parsley, [Am]sage, rose[C]mary and [Am]thyme.
Re[C]member me to [G]one who lives [Am]there,
She [G]once was a [Em]true love of [Am]mine.

[Am]Tell her to make me a [G]cambric [Am]shirt,
[C]Parsley, [Am]sage, rose[C]mary and [Am]thyme.
With[C]out no seams nor [G]needle[Am]work,
Then [G]she'll be a [Em]true love of [Am]mine.`,
  },
  {
    id: 'k-jingle-bells',
    title: 'Jingle Bells',
    artist: 'James Pierpont (1857)',
    bpm: 100,
    capo: 0,
    strummingPattern: 'Шестёрка (↓ ↓ ↑ ↑ ↓ ↑)',
    isBuiltin: true,
    content: `[G]Dashing through the snow, in a one-horse open [C]sleigh,
[D]O'er the fields we go, laughing all the [G]way!
[G]Bells on bobtail ring, making spirits [C]bright,
What [D]fun it is to ride and sing a sleighing song to[G]night!

[G]Jingle bells, jingle bells, jingle all the way!
[C]Oh, what fun it [G]is to ride in a [A]one-horse open [D]sleigh!
[G]Jingle bells, jingle bells, jingle all the way!
[C]Oh, what fun it [G]is to ride in a [D]one-horse open [G]sleigh!`,
  },
  {
    id: 'k-happy-birthday',
    title: 'Happy Birthday (С Днём Рождения)',
    artist: 'Traditional',
    bpm: 84,
    capo: 0,
    strummingPattern: 'Вальс 3/4 (↓ ↓ ↑ ↓ ↑)',
    isBuiltin: true,
    content: `Happy [G]birthday to [D]you,
Happy [D]birthday to [G]you,
Happy [G]birthday, dear [C]friend,
Happy [G]birthday [D]to [G]you!

С Днём рож[G]денья те[D]бя,
С Днём рож[D]денья те[G]бя,
С Днём рож[G]денья, наш [C]друг,
С Днём рож[G]денья [D]те[G]бя!`,
  },
];
