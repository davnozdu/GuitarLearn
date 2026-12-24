import React, { useState } from 'react';
import { Plus, Trash2, Play, Upload, Save, Volume2 } from 'lucide-react';
import type { Lesson, NoteStep, UserSettings } from '../../../shared/types';
import { FINGER_INFO, fretToNoteName } from '../audio/musicTheory';
import { playFretNote } from '../audio/synth';
import { Fretboard } from './Fretboard';
import { api } from '../api/client';

interface SongsViewProps {
  customSongs: Lesson[];
  settings: UserSettings;
  onSongsChanged: () => void;
  onPracticeLesson: (lessonId: string) => void;
}

export const SongsView: React.FC<SongsViewProps> = ({
  customSongs,
  settings,
  onSongsChanged,
  onPracticeLesson,
}) => {
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [bpm, setBpm] = useState(76);
  const [activeFinger, setActiveFinger] = useState<0 | 1 | 2 | 3 | 4>(1);
  const [steps, setSteps] = useState<NoteStep[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFretClick = (stringNumber: 1 | 2 | 3 | 4 | 5 | 6, fret: number) => {
    const finger: 0 | 1 | 2 | 3 | 4 = fret === 0 ? 0 : activeFinger === 0 ? 1 : activeFinger;
    setSteps((prev) => [...prev, { string: stringNumber, fret, finger }]);
  };

  const handlePreview = () => {
    const beatMs = Math.round((60 / Math.max(40, bpm)) * 1000);
    steps.forEach((st, idx) => {
      window.setTimeout(() => {
        playFretNote(st.string, st.fret, settings.referenceVolume);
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
      onSongsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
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

  return (
    <div className="space-y-6">
      {/* Song Builder */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-white">Конструктор своих песен и риффов</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Кликайте по ладам на грифе, чтобы составить свою мелодию, или импортируйте JSON-файл.
            </p>
          </div>
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer">
            <Upload className="w-4 h-4 text-sky-400" />
            Импорт JSON
            <input type="file" accept=".json,application/json" onChange={handleImportJson} className="hidden" />
          </label>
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
          fretCount={12}
          extraMarkers={steps}
          leftHanded={settings.leftHanded}
          showNoteNames={settings.showNoteNames}
          onFretClick={handleFretClick}
          previewVolume={settings.referenceVolume}
        />

        {/* Added steps chips */}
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
                {idx + 1}. <strong>{fretToNoteName(st.string, st.fret)}</strong> (S{st.string}•L{st.fret})
              </button>
            ))
          )}
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}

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
          Сохранённые пользовательские песни ({customSongs.length})
        </h3>
        {customSongs.length === 0 ? (
          <p className="text-sm text-slate-400">
            Вы пока не добавили свои песни. Создайте упражнение выше — оно сохранится в SQLite на сервере и появится на всех ваших устройствах.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {customSongs.map((song) => (
              <div
                key={song.id}
                className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="font-bold text-sm text-white">{song.title}</div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {song.steps.length} нот • {song.bpm} BPM
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onPracticeLesson(song.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Играть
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
