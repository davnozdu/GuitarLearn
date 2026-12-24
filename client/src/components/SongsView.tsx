import React, { useState } from 'react';
import {
  Plus,
  Trash2,
  Play,
  Upload,
  Save,
  Volume2,
  FileMusic,
  CheckCircle2,
  X,
  Search,
  BookOpenCheck,
  Sparkles,
  Loader2,
  Download,
  Wand2,
  AudioWaveform,
  Cpu,
} from 'lucide-react';
import type {
  DifficultyLevel,
  GuitarProParseResult,
  GuitarProTrackSummary,
  Lesson,
  NoteStep,
  UserSettings,
} from '../../../shared/types';
import { FINGER_INFO, fretToNoteName } from '../audio/musicTheory';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import { playFretNote } from '../audio/synth';
import {
  transcribeAudioWithSpotifyAI,
  type SpotifyBasicPitchResult,
} from '../audio/basicPitchEngine';
import { Fretboard } from './Fretboard';
import { api } from '../api/client';

interface SongsViewProps {
  starterSongs: Lesson[];
  customSongs: Lesson[];
  completedLessonIds: string[];
  settings: UserSettings;
  onSongsChanged: () => void;
  onPracticeLesson: (lessonId: string) => void;
}

export const SongsView: React.FC<SongsViewProps> = ({
  starterSongs,
  customSongs,
  completedLessonIds,
  settings,
  onSongsChanged,
  onPracticeLesson,
}) => {
  const [songQuery, setSongQuery] = useState('');
  const [songDiffFilter, setSongDiffFilter] = useState<'all' | 'beginner' | 'easy' | 'intermediate'>('all');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiDifficulty, setAiDifficulty] = useState<DifficultyLevel>('beginner');
  const [aiNoteCount, setAiNoteCount] = useState(16);
  const [aiFocusProblems, setAiFocusProblems] = useState(true);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [bpm, setBpm] = useState(76);
  const [activeFinger, setActiveFinger] = useState<0 | 1 | 2 | 3 | 4>(1);
  const [steps, setSteps] = useState<NoteStep[]>([]);
  const [saving, setSaving] = useState(false);
  const [importingGp, setImportingGp] = useState(false);
  const [importingMidi, setImportingMidi] = useState(false);
  const [gpPreview, setGpPreview] = useState<GuitarProParseResult | null>(null);
  const [textNotesInput, setTextNotesInput] = useState('');
  const [textNotesTitle, setTextNotesTitle] = useState('');
  const [textNotesBpm, setTextNotesBpm] = useState(84);
  const [convertedSteps, setConvertedSteps] = useState<NoteStep[]>([]);
  const [convertingNotes, setConvertingNotes] = useState(false);
  const [spotifyRunning, setSpotifyRunning] = useState(false);
  const [spotifyPct, setSpotifyPct] = useState(0);
  const [spotifyStage, setSpotifyStage] = useState('');
  const [spotifyResult, setSpotifyResult] = useState<{
    title: string;
    data: SpotifyBasicPitchResult;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleFretClick = (stringNumber: 1 | 2 | 3 | 4 | 5 | 6, fret: number) => {
    const finger: 0 | 1 | 2 | 3 | 4 =
      fret === 0 ? 0 : activeFinger === 0 ? 1 : activeFinger;
    setSteps((prev) => [...prev, { string: stringNumber, fret, finger }]);
  };

  const preset = INSTRUMENT_PRESETS[settings.guitarType];
  const handlePreview = () => {
    const beatMs = Math.round((60 / Math.max(40, bpm)) * 1000);
    steps.slice(0, 24).forEach((st, idx) => {
      window.setTimeout(() => {
        playFretNote(
          st.string,
          st.fret,
          settings.referenceVolume,
          preset.synthTimbre,
          preset.tuningOffset
        );
      }, idx * beatMs);
    });
  };

  const handleSave = async () => {
    if (!title.trim() || steps.length === 0) {
      setError('Укажите название и добавьте хотя бы одну ноту кликом по грифу.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await api.createCustomSong({
        title: title.trim(),
        subtitle: subtitle.trim() || `Пользовательское упражнение (${steps.length} нот)`,
        category: 'custom',
        difficulty: 'beginner',
        bpm,
        description: subtitle.trim() || 'Создано в редакторе грифа GuitarLearn.',
        tips: [],
        steps,
      });
      setTitle('');
      setSubtitle('');
      setSteps([]);
      setNotice('Песня сохранена на сервере и доступна во вкладке «Уроки и гаммы».');
      onSongsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  const handleImportGuitarPro = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingGp(true);
    setError(null);
    setNotice(null);
    try {
      const parsed = await api.importGuitarPro(file);
      setGpPreview(parsed);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Не удалось импортировать файл Guitar Pro'
      );
    } finally {
      setImportingGp(false);
      e.target.value = '';
    }
  };

  const handleSaveGpTrack = async (track: GuitarProTrackSummary) => {
    if (!gpPreview) return;
    setSaving(true);
    setError(null);
    try {
      const fullTitle = gpPreview.artist
        ? `${gpPreview.artist} — ${gpPreview.title} (${track.name})`
        : `${gpPreview.title} (${track.name})`;
      const created = await api.createCustomSong({
        title: fullTitle,
        subtitle: `Guitar Pro • ${track.barCount} тактов • ${track.noteCount} нот`,
        category: 'custom',
        difficulty: 'easy',
        bpm: gpPreview.bpm,
        description: `Импортировано из Guitar Pro. Совет: используйте петлю A–B и замедление 50%–75% для сложных тактов.`,
        tips: [
          'Начните с 50% или 75% темпа в режиме ожидания, чтобы выучить аппликатуру.',
          'Выделите сложный фрагмент через петлю A–B в уроке.',
        ],
        steps: track.steps,
      });
      setGpPreview(null);
      onSongsChanged();
      onPracticeLesson(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения дорожки');
    } finally {
      setSaving(false);
    }
  };

  const handleImportMidi = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingMidi(true);
    setError(null);
    setNotice(null);
    try {
      const parsed = await api.importMidi(file);
      setGpPreview(parsed);
      setNotice(`MIDI разобран: найдено дорожек ${parsed.tracks.length}. Выберите дорожку ниже!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось импортировать MIDI-файл');
    } finally {
      setImportingMidi(false);
      e.target.value = '';
    }
  };

  const handleConvertTextNotes = async (overrideText?: string) => {
    const raw = (overrideText ?? textNotesInput).trim();
    if (!raw) {
      setError('Введите ноты (например: Ми4 Фа#4 Соль4 Ля4 Си4 или E4 F#4 G4 A4 B4).');
      return;
    }
    setConvertingNotes(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.convertTextNotes(raw);
      setConvertedSteps(res.steps);
      setNotice(`Сконвертировано ${res.steps.length} нот в удобную гитарную табулатуру!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка конвертации нот');
    } finally {
      setConvertingNotes(false);
    }
  };

  const handleDownloadMidi = async (
    songTitle: string,
    songBpm: number,
    songSteps: NoteStep[]
  ) => {
    try {
      const blob = await api.exportMidiBlob({
        title: songTitle,
        bpm: songBpm,
        steps: songSteps,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${songTitle.replace(/[^a-zA-Z0-9а-яА-Я_-]+/g, '_').slice(0, 40) || 'song'}.mid`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка экспорта MIDI');
    }
  };

  const handleSaveConvertedSong = async () => {
    if (convertedSteps.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      const created = await api.createCustomSong({
        title: textNotesTitle.trim() || 'Конвертация из нот',
        subtitle: `Из текстовых нот • ${convertedSteps.length} нот`,
        category: 'custom',
        difficulty: 'beginner',
        bpm: textNotesBpm,
        description: 'Автоматически сконвертировано в гитарную табулатуру из текстовых нот.',
        tips: ['Алгоритм подобрал наиболее удобные лады и пальцы для начинающих.'],
        steps: convertedSteps,
      });
      setConvertedSteps([]);
      setTextNotesInput('');
      setTextNotesTitle('');
      onSongsChanged();
      onPracticeLesson(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  const handleSpotifyAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSpotifyRunning(true);
    setSpotifyPct(5);
    setSpotifyStage('Подготовка аудио...');
    setSpotifyResult(null);
    setError(null);
    setNotice(null);
    try {
      const res = await transcribeAudioWithSpotifyAI(file, {
        semitoneOffset: preset.tuningOffset + (settings.capoFret || 0),
        maxNotes: 96,
        onProgress: (pct, stage) => {
          setSpotifyPct(pct);
          setSpotifyStage(stage);
        },
      });
      if (res.guitarSteps.length === 0) {
        setError('Нейросеть Spotify не нашла чётких гитарных нот в этом файле. Попробуйте запись чище.');
      } else {
        const baseName = file.name.replace(/\.[^.]+$/, '');
        setSpotifyResult({ title: baseName, data: res });
        setNotice(
          `Spotify Basic Pitch распознал ${res.notes.length} полифонических нот (${res.guitarSteps.length} шагов табулатуры)!`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `Ошибка Spotify Basic Pitch: ${err.message}`
          : 'Не удалось распознать аудиофайл'
      );
    } finally {
      setSpotifyRunning(false);
      e.target.value = '';
    }
  };

  const handleSaveSpotifySong = async () => {
    if (!spotifyResult) return;
    setSaving(true);
    setError(null);
    try {
      const created = await api.createCustomSong({
        title: `🎧 ${spotifyResult.title}`,
        subtitle: `Spotify Basic Pitch AI • ${spotifyResult.data.guitarSteps.length} нот • ~${spotifyResult.data.estimatedBpm} BPM`,
        category: 'custom',
        difficulty: 'easy',
        bpm: spotifyResult.data.estimatedBpm,
        description: `Снято нейросетью Spotify Basic Pitch прямо на вашем устройстве.${
          spotifyResult.data.detectedChords.length > 0
            ? ` Найденные аккорды: ${spotifyResult.data.detectedChords.join(' → ')}.`
            : ''
        }`,
        tips: [
          'Начните с 50% или 75% темпа в режиме ожидания, чтобы спокойно выучить снятую мелодию.',
        ],
        steps: spotifyResult.data.guitarSteps,
      });
      setSpotifyResult(null);
      onSongsChanged();
      onPracticeLesson(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<Lesson>;
      if (!parsed.title || !Array.isArray(parsed.steps) || parsed.steps.length === 0) {
        throw new Error('JSON должен содержать поля title и steps[]');
      }
      await api.createCustomSong({
        title: parsed.title,
        subtitle: parsed.subtitle || 'Импортировано из JSON',
        category: 'custom',
        difficulty: parsed.difficulty || 'beginner',
        bpm: parsed.bpm || 76,
        description: parsed.description || '',
        tips: parsed.tips || [],
        steps: parsed.steps,
      });
      setNotice(`Импортировано: ${parsed.title}`);
      onSongsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Неверный формат JSON файла');
    } finally {
      e.target.value = '';
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteCustomSong(id);
    onSongsChanged();
  };

  const handleGenerateAiSong = async (customPrompt?: string) => {
    const promptToUse = (customPrompt ?? aiPrompt).trim();
    if (!promptToUse) {
      setError('Напишите, какую песенку или упражнение придумать.');
      return;
    }
    setAiGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const created = await api.generateAiSong({
        prompt: promptToUse,
        difficulty: aiDifficulty,
        noteCount: aiNoteCount,
        focusProblemNotes: aiFocusProblems,
      });
      setAiPrompt('');
      setNotice(`ИИ создал упражнение «${created.title}» (${created.steps.length} нот)!`);
      onSongsChanged();
      onPracticeLesson(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка генерации через ИИ');
    } finally {
      setAiGenerating(false);
    }
  };

  const filteredStarterSongs = starterSongs.filter((s) => {
    if (songDiffFilter !== 'all' && s.difficulty !== songDiffFilter) return false;
    if (!songQuery.trim()) return true;
    const q = songQuery.trim().toLowerCase();
    return (
      s.title.toLowerCase().includes(q) ||
      s.subtitle.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Built-in Curated Starter Songbook (15 ready-to-play songs!) */}
      <div className="rounded-2xl border border-emerald-500/30 bg-slate-900/75 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 shrink-0">
              <BookOpenCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">
                Встроенный сборник песен ({starterSongs.length})
              </h2>
              <p className="text-xs text-slate-400">
                Готовые популярные и классические мелодии уже внутри образа — работают на классике, акустике, гиталеле и электрогитаре!
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={songQuery}
                onChange={(e) => setSongQuery(e.target.value)}
                placeholder="Поиск песни..."
                className="rounded-xl border border-slate-700 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none w-44"
              />
            </div>
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-xs">
              {(
                [
                  ['all', 'Все'],
                  ['beginner', 'С нуля'],
                  ['easy', 'Лёгкие'],
                  ['intermediate', 'Сложнее'],
                ] as ['all' | 'beginner' | 'easy' | 'intermediate', string][]
              ).map(([d, label]) => (
                <button
                  key={d}
                  onClick={() => setSongDiffFilter(d)}
                  className={`rounded-lg px-2.5 py-1 font-semibold cursor-pointer ${
                    songDiffFilter === d
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filteredStarterSongs.map((song) => {
            const isDone = completedLessonIds.includes(song.id);
            return (
              <div
                key={song.id}
                className="rounded-2xl border border-slate-800 bg-slate-950/75 p-4 flex flex-col justify-between gap-3 hover:border-emerald-500/40 transition"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-bold text-sm text-white leading-snug">
                      {song.title}
                    </div>
                    {isDone && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                    {song.subtitle}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <span
                      className={`rounded px-1.5 py-0.5 font-semibold ${
                        song.difficulty === 'beginner'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : song.difficulty === 'easy'
                            ? 'bg-sky-500/15 text-sky-300'
                            : 'bg-purple-500/15 text-purple-300'
                      }`}
                    >
                      {song.difficulty === 'beginner'
                        ? 'С нуля'
                        : song.difficulty === 'easy'
                          ? 'Лёгкая'
                          : 'Сложнее'}
                    </span>
                    <span>{song.steps.length} нот</span>
                    <span>• {song.bpm} BPM</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => void handleDownloadMidi(song.title, song.bpm, song.steps)}
                      className="rounded-xl border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:text-sky-300 hover:border-sky-500/40 cursor-pointer"
                      title="Скачать как MIDI (.mid)"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => onPracticeLesson(song.id)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Учить
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* AI Song & Exercise Generator */}
      <div className="rounded-2xl border border-purple-500/35 bg-gradient-to-r from-purple-950/50 via-slate-900/80 to-sky-950/40 p-5 space-y-3.5">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-purple-500/20 text-purple-300 shrink-0">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">
              ИИ-генератор песен и персональных упражнений
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Попросите подключённую LLM (Ollama / DeepSeek / OpenAI) сочинить простую мелодию, перебор или упражнение именно на ваши проблемные ноты.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {[
            'Лёгкая красивая мелодия на 1-й и 2-й струнах для новичка',
            'Упражнение на мои проблемные ноты и мизинец',
            'Спокойный грустный перебор в Ля миноре',
            'Простой качающий рок-рифф на басовых струнах',
          ].map((idea) => (
            <button
              key={idea}
              type="button"
              onClick={() => setAiPrompt(idea)}
              className="rounded-lg border border-purple-400/25 bg-slate-950/70 px-2.5 py-1 text-purple-200 hover:border-purple-400/60 cursor-pointer"
            >
              + {idea}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="Например: придумай весёлую простую песенку на 3 ладах для гиталеле..."
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
          />
          <button
            onClick={() => void handleGenerateAiSong()}
            disabled={aiGenerating}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-purple-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-purple-400 shadow-lg shadow-purple-500/20 cursor-pointer disabled:opacity-60 shrink-0"
          >
            {aiGenerating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            {aiGenerating ? 'Сочиняю...' : 'Сгенерировать и учить'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
          <select
            value={aiDifficulty}
            onChange={(e) => setAiDifficulty(e.target.value as DifficultyLevel)}
            className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-200"
          >
            <option value="beginner">Уровень: С нуля (лады 0–4)</option>
            <option value="easy">Уровень: Лёгкий (лады 0–7)</option>
            <option value="intermediate">Уровень: Средний</option>
          </select>

          <select
            value={aiNoteCount}
            onChange={(e) => setAiNoteCount(Number(e.target.value))}
            className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-200"
          >
            <option value={12}>12 нот (короткое)</option>
            <option value={16}>16 нот (стандарт)</option>
            <option value={24}>24 ноты (полная мелодия)</option>
          </select>

          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={aiFocusProblems}
              onChange={(e) => setAiFocusProblems(e.target.checked)}
              className="accent-purple-400"
            />
            <span>Учитывать мои проблемные ноты</span>
          </label>
        </div>
      </div>

      {/* Guitar Pro, MusicXML & MIDI (.mid) Import Banner */}
      <div className="rounded-2xl border border-sky-500/30 bg-gradient-to-r from-sky-950/60 via-slate-900/80 to-emerald-950/40 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300 shrink-0">
              <FileMusic className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">
                Импорт MIDI (.mid), Guitar Pro (.gp5/.gpx) и MusicXML → Табы
              </h2>
              <p className="text-xs text-slate-300 mt-0.5 max-w-2xl">
                Загрузите любой MIDI или Guitar Pro файл — умный алгоритм сам подберёт удобные лады и пальцы для гитары, разберёт дорожки и создаст интерактивный урок!
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <label className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/20 cursor-pointer">
              <Upload className="w-4 h-4" />
              {importingMidi ? 'Конвертирую MIDI...' : 'MIDI (.mid) → Табы'}
              <input
                type="file"
                accept=".mid,.midi,audio/midi"
                onChange={handleImportMidi}
                disabled={importingMidi}
                className="hidden"
              />
            </label>

            <label className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400 shadow-lg shadow-sky-500/20 cursor-pointer">
              <Upload className="w-4 h-4" />
              {importingGp ? 'Разбираю файл...' : 'Guitar Pro / MusicXML'}
              <input
                type="file"
                accept=".gp,.gp3,.gp4,.gp5,.gpx,.xml,.mxl,.tex"
                onChange={handleImportGuitarPro}
                disabled={importingGp}
                className="hidden"
              />
            </label>

            <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer">
              <Upload className="w-4 h-4 text-emerald-400" />
              JSON
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleImportJson}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {/* Parsed Guitar Pro Track Picker */}
        {gpPreview && (
          <div className="mt-4 rounded-2xl border border-sky-400/40 bg-slate-950/85 p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-white">
                  {gpPreview.artist ? `${gpPreview.artist} — ` : ''}
                  {gpPreview.title}
                </div>
                <div className="text-xs text-slate-400">
                  Темп: {gpPreview.bpm} BPM • Найдено гитарных дорожек: {gpPreview.tracks.length}. Выберите дорожку для обучения:
                </div>
              </div>
              <button
                onClick={() => setGpPreview(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {gpPreview.tracks.map((tr) => (
                <div
                  key={tr.index}
                  className="rounded-xl border border-slate-800 bg-slate-900/90 p-3 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-bold text-white">{tr.name}</div>
                    <div className="text-xs text-slate-400">
                      {tr.noteCount} нот • {tr.barCount} тактов • {tr.stringCount} струн
                    </div>
                  </div>
                  <button
                    onClick={() => handleSaveGpTrack(tr)}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Учить эту дорожку
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* On-Device Spotify Basic Pitch Neural Network: Audio (MP3/WAV/M4A) -> Guitar Tabs & MIDI! */}
      <div className="rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-emerald-950/55 via-slate-900/85 to-teal-950/45 p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 shrink-0">
              <AudioWaveform className="w-6 h-6" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold text-emerald-300 mb-1">
                <Cpu className="w-3 h-3" />
                Нейросеть Spotify Basic Pitch • 100% на вашем устройстве
              </div>
              <h2 className="text-lg font-bold text-white">
                Аудио (MP3 / WAV / M4A) → Гитарная табулатура и MIDI
              </h2>
              <p className="text-xs text-slate-300 mt-0.5 max-w-2xl">
                Загрузите запись гитары (до 60 сек) — полифоническая нейросеть от Spotify прямо в вашем браузере снимет ноты, аккорды и бенды и разложит их на удобные лады!
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/20 cursor-pointer shrink-0">
            {spotifyRunning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Upload className="w-4 h-4" />
            )}
            {spotifyRunning ? `Анализ ${spotifyPct}%...` : 'Загрузить MP3 / WAV / M4A'}
            <input
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm"
              onChange={handleSpotifyAudioUpload}
              disabled={spotifyRunning}
              className="hidden"
            />
          </label>
        </div>

        {spotifyRunning && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-emerald-200">
              <span>{spotifyStage}</span>
              <span className="font-mono font-bold">{spotifyPct}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 to-sky-400 transition-all duration-150"
                style={{ width: `${spotifyPct}%` }}
              />
            </div>
          </div>
        )}

        {spotifyResult && (
          <div className="rounded-2xl border border-emerald-400/40 bg-slate-950/85 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-white">
                  🎧 {spotifyResult.title}
                </div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Снято нот: <strong className="text-emerald-300">{spotifyResult.data.notes.length}</strong> •
                  Шагов табулатуры: <strong className="text-white">{spotifyResult.data.guitarSteps.length}</strong> •
                  Темп: <strong className="text-sky-300">~{spotifyResult.data.estimatedBpm} BPM</strong> •
                  Диапазон: {spotifyResult.data.pitchRange}
                  {spotifyResult.data.bendCount > 0 && ` • Бендов: ${spotifyResult.data.bendCount}`}
                </div>
                {spotifyResult.data.detectedChords.length > 0 && (
                  <div className="text-xs text-amber-300 mt-1">
                    Обнаруженные аккорды: <strong>{spotifyResult.data.detectedChords.join(' → ')}</strong>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const beatMs = Math.round((60 / Math.max(45, spotifyResult.data.estimatedBpm)) * 1000);
                    spotifyResult.data.guitarSteps.slice(0, 24).forEach((st, idx) => {
                      window.setTimeout(() => {
                        playFretNote(
                          st.string,
                          st.fret,
                          settings.referenceVolume,
                          preset.synthTimbre,
                          preset.tuningOffset
                        );
                      }, idx * beatMs);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5 text-sky-400" />
                  Послушать
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadMidi(
                      spotifyResult.title,
                      spotifyResult.data.estimatedBpm,
                      spotifyResult.data.guitarSteps
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-bold text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Скачать MIDI
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveSpotifySong()}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-black text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Сохранить и учить
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Text Notes -> Guitar Tablature + MIDI Exporter */}
      <div className="rounded-2xl border border-amber-500/30 bg-slate-900/75 p-5 space-y-3.5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300 shrink-0">
            <Wand2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">
              Конвертер «Ноты текстом → Табулатура и MIDI (.mid)»
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Введите любые ноты по-русски (<code>Ми4 Фа#4 Соль4 Ля4 Си4</code>) или латиницей (<code>E4 F#4 G4 A4 B4</code>) — система сама подберёт удобные лады и позволит скачать MIDI или сразу учить на грифе!
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {[
            { label: 'Пример: Ода к радости', text: 'Ми4 Ми4 Фа4 Соль4 Соль4 Фа4 Ми4 Ре4 До4 До4 Ре4 Ми4 Ми4 Ре4 Ре4' },
            { label: 'Пример: Кузнечик', text: 'A3 E3 A3 E3 A3 G#3 G#3 G#3 E3 G#3 E3 G#3 A3 A3' },
            { label: 'Пример: Гамма Ля минор', text: 'Ля3 Си3 До4 Ре4 Ми4 Фа4 Соль4 Ля4' },
          ].map((ex) => (
            <button
              key={ex.label}
              type="button"
              onClick={() => {
                setTextNotesTitle(ex.label.replace('Пример: ', ''));
                setTextNotesInput(ex.text);
                void handleConvertTextNotes(ex.text);
              }}
              className="rounded-lg border border-amber-400/25 bg-slate-950/70 px-2.5 py-1 text-amber-200 hover:border-amber-400/60 cursor-pointer"
            >
              + {ex.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            value={textNotesTitle}
            onChange={(e) => setTextNotesTitle(e.target.value)}
            placeholder="Название мелодии"
            className="sm:col-span-3 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
          <input
            type="text"
            value={textNotesInput}
            onChange={(e) => setTextNotesInput(e.target.value)}
            placeholder="Вставьте ноты через пробел: Ми4 Фа#4 Соль4 Ля4 Си4..."
            className="sm:col-span-7 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleConvertTextNotes()}
            disabled={convertingNotes}
            className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 py-2 text-xs font-black text-slate-950 hover:bg-amber-300 cursor-pointer disabled:opacity-60"
          >
            <Wand2 className="w-3.5 h-3.5" />
            В табы!
          </button>
        </div>

        {convertedSteps.length > 0 && (
          <div className="rounded-2xl border border-amber-400/35 bg-slate-950/85 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {convertedSteps.map((st, i) => (
                <span
                  key={i}
                  className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-200"
                >
                  <strong>{fretToNoteName(st.string, st.fret, preset.tuningOffset)}</strong>{' '}
                  <span className="text-amber-300 font-mono">S{st.string}•L{st.fret}</span>
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span>Темп:</span>
                <input
                  type="number"
                  min={40}
                  max={180}
                  value={textNotesBpm}
                  onChange={(e) => setTextNotesBpm(Number(e.target.value))}
                  className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-white font-bold"
                />
                <span>BPM</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const beatMs = Math.round((60 / Math.max(40, textNotesBpm)) * 1000);
                    convertedSteps.slice(0, 24).forEach((st, idx) => {
                      window.setTimeout(() => {
                        playFretNote(
                          st.string,
                          st.fret,
                          settings.referenceVolume,
                          preset.synthTimbre,
                          preset.tuningOffset
                        );
                      }, idx * beatMs);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5 text-sky-400" />
                  Послушать
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadMidi(
                      textNotesTitle.trim() || 'notes-melody',
                      textNotesBpm,
                      convertedSteps
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-bold text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Скачать MIDI (.mid)
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveConvertedSong()}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-black text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Сохранить и учить
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Visual Fretboard Song Builder */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-4">
        <div>
          <h3 className="text-lg font-bold text-white">Конструктор своих мелодий и риффов</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Кликайте по ладам на грифе, чтобы составить своё упражнение или любимый рифф.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Название песни или риффа *"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <input
            type="text"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="Краткое описание (опц.)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs">
            <span className="text-slate-400">BPM:</span>
            <input
              type="number"
              min={40}
              max={180}
              value={bpm}
              onChange={(e) => setBpm(Number(e.target.value))}
              className="w-16 bg-transparent text-white font-bold focus:outline-none"
            />
            <span className="text-slate-500 ml-auto">Палец:</span>
            {([1, 2, 3, 4] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setActiveFinger(f)}
                className={`h-6 w-6 rounded-full text-xs font-black cursor-pointer transition ${
                  activeFinger === f ? 'ring-2 ring-white scale-110' : 'opacity-65'
                }`}
                style={{ backgroundColor: FINGER_INFO[f].color, color: '#020617' }}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <Fretboard
          fretCount={preset.fretCount}
          extraMarkers={steps}
          leftHanded={settings.leftHanded}
          showNoteNames={settings.showNoteNames}
          onFretClick={handleFretClick}
          previewVolume={settings.referenceVolume}
          synthTimbre={preset.synthTimbre}
          semitoneOffset={preset.tuningOffset}
        />

        <div className="flex flex-wrap items-center gap-1.5 min-h-[38px] rounded-xl border border-slate-800 bg-slate-950/70 p-2">
          {steps.length === 0 ? (
            <span className="text-xs text-slate-500 px-2">
              <Plus className="w-3.5 h-3.5 inline mr-1" />
              Нажмите на любой лад на грифе выше, чтобы добавить первую ноту...
            </span>
          ) : (
            steps.map((st, idx) => (
              <button
                key={idx}
                onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 hover:border-rose-500/50 hover:text-rose-300 cursor-pointer"
                title="Нажмите, чтобы удалить ноту"
              >
                {idx + 1}. <strong>{fretToNoteName(st.string, st.fret, preset.tuningOffset)}</strong> (S{st.string}•L{st.fret})
              </button>
            ))
          )}
        </div>

        <div className="flex flex-wrap gap-2 justify-end">
          {steps.length > 0 && (
            <>
              <button
                onClick={() => setSteps([])}
                className="rounded-xl border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Очистить
              </button>
              <button
                onClick={handlePreview}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                <Volume2 className="w-4 h-4 text-sky-400" />
                Прослушать
              </button>
            </>
          )}
          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Сохранение...' : 'Сохранить на сервер'}
          </button>
        </div>
      </div>

      {/* Saved Custom Songs */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <h3 className="text-base font-bold text-white mb-3">
          Сохранённые песни и табы ({customSongs.length})
        </h3>
        {customSongs.length === 0 ? (
          <p className="text-sm text-slate-400">
            Пока нет добавленных песен. Загрузите файл Guitar Pro выше или соберите свой рифф на грифе.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {customSongs.map((song) => (
              <div
                key={song.id}
                className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-bold text-sm text-white truncate">{song.title}</div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {song.subtitle} • {song.bpm} BPM
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => void handleDownloadMidi(song.title, song.bpm, song.steps)}
                    className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:text-sky-300 cursor-pointer"
                    title="Скачать MIDI (.mid)"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onPracticeLesson(song.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Учить
                  </button>
                  <button
                    onClick={() => handleDelete(song.id)}
                    className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
