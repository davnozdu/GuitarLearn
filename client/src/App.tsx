import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Guitar,
  BookOpen,
  Waves,
  BarChart3,
  Music,
  Settings,
  Gauge,
  Zap,
  Layers,
  Timer,
  LogOut,
  Ear,
  GraduationCap,
  Wrench,
  Music2,
  Map as MapIcon,
  Gamepad2,
  Mic2,
  Camera,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type AuthStatus,
  type ChordSong,
  type DiaryEntry,
  type GuitarType,
  type Lesson,
  type ProgressStats,
  type RecordingItem,
  type ServerInfo,
  type UserSettings,
} from '../../shared/types';
import { api } from './api/client';
import { useKeepScreenAwake } from './useDevice';
import { EMPTY_FRAME, useAudioEngine } from './audio/useAudioEngine';
import { CALIBRATION_LISTEN, type CalibrationResult } from './audio/micCalibration';
import {
  applyMicProfile,
  loadLastInput,
  loadMicProfile,
  saveLastInput,
  saveMicProfile,
  splitSettingsPatch,
} from './audio/micProfile';
import { INSTRUMENT_PRESETS } from './audio/instrumentPresets';
import { TUNING_PRESETS } from './audio/musicTheory';
import { getEffectiveTuning } from './audio/effectiveTuning';
import { BUILTIN_LESSONS } from './data/curriculum';
import { STARTER_SONGBOOK } from './data/songbook';
import { BUILTIN_KARAOKE_SONGS } from './data/karaokeSongs';
import { AudioBar } from './components/AudioBar';
import { TunerView } from './components/TunerView';
import { MetronomeView } from './components/MetronomeView';
import { PracticeView } from './components/PracticeView';
import { SpeedTrainerView } from './components/SpeedTrainerView';
import { ChordTrainerView } from './components/ChordTrainerView';
import { FreePlayView } from './components/FreePlayView';
import { EarTrainingView } from './components/EarTrainingView';
import { NoteTrainerView } from './components/NoteTrainerView';
import { JourneyView } from './components/JourneyView';
import { ArcadeGamesView } from './components/ArcadeGamesView';
import { AnimatedCoach } from './components/AnimatedCoach';
import { ProgressView } from './components/ProgressView';
import { SongsView } from './components/SongsView';
import { KaraokeView } from './components/KaraokeView';
import { PostureCoachView } from './components/PostureCoachView';
import { SettingsView } from './components/SettingsView';
import { PrePracticeTunerModal } from './components/PrePracticeTunerModal';
import { MicCalibrationModal } from './components/MicCalibrationModal';
import { AuthGate } from './components/AuthGate';

type TabId =
  | 'journey'
  | 'lessons'
  | 'notes'
  | 'speed'
  | 'chords'
  | 'ear'
  | 'arcade'
  | 'songs'
  | 'karaoke'
  | 'tuner'
  | 'metronome'
  | 'freeplay'
  | 'posture'
  | 'progress'
  | 'settings';

type SectionId = 'learn' | 'songs' | 'tools' | 'progress' | 'settings';

const PRIMARY_NAV: {
  id: Exclude<SectionId, 'settings'>;
  label: string;
  defaultTab: TabId;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'learn', label: 'Обучение', defaultTab: 'lessons', icon: GraduationCap },
  { id: 'songs', label: 'Песни', defaultTab: 'songs', icon: Music },
  { id: 'tools', label: 'Инструменты', defaultTab: 'tuner', icon: Wrench },
  { id: 'progress', label: 'Прогресс', defaultTab: 'progress', icon: BarChart3 },
];

const LEARN_SUBTABS: {
  id: TabId;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'journey', label: 'Путь с нуля', hint: '14 шагов, 10-минутка и гид новичка', icon: MapIcon },
  { id: 'lessons', label: 'Уроки', hint: 'Пошаговый разбор и песни', icon: BookOpen },
  { id: 'notes', label: 'Ноты', hint: 'Тренажёр нот на грифе и нотном стане', icon: Music2 },
  { id: 'speed', label: 'Скорость', hint: 'Паук и авторазгон BPM', icon: Zap },
  { id: 'chords', label: 'Аккорды', hint: 'Бой, перебор и связки', icon: Layers },
  { id: 'ear', label: 'Слух', hint: 'Угадай ноту на грифе', icon: Ear },
  { id: 'arcade', label: 'Игры 60с', hint: 'Битва аккордов и спринт нот', icon: Gamepad2 },
];

const TOOLS_SUBTABS: {
  id: TabId;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'tuner', label: 'Тюнер', hint: 'Настройка всех 6 струн', icon: Gauge },
  { id: 'metronome', label: 'Метроном и грувы', hint: 'Ритм и барабаны', icon: Timer },
  { id: 'freeplay', label: 'Свободная игра', hint: 'Гаммы, лупер, осциллограф и запись', icon: Waves },
  { id: 'posture', label: 'Постановка рук', hint: 'Умное зеркало: анализ кистей и осанки на устройстве', icon: Camera },
];

const SONGS_SUBTABS: {
  id: TabId;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'karaoke', label: 'Караоке с аккордами', hint: 'Текст, аккорды, автопрокрутка и транспозер', icon: Mic2 },
  { id: 'songs', label: 'Мелодии, табы и MIDI', hint: '44 мелодии, конвертер MIDI/нот и Guitar Pro', icon: Music },
];

function getSectionForTab(tab: TabId): SectionId {
  if (
    tab === 'journey' ||
    tab === 'lessons' ||
    tab === 'notes' ||
    tab === 'speed' ||
    tab === 'chords' ||
    tab === 'ear' ||
    tab === 'arcade'
  ) {
    return 'learn';
  }
  if (tab === 'tuner' || tab === 'metronome' || tab === 'freeplay' || tab === 'posture') return 'tools';
  if (tab === 'songs' || tab === 'karaoke') return 'songs';
  if (tab === 'progress') return 'progress';
  return 'settings';
}

const NO_BEST_BPM: Record<string, number> = {};

export function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('journey');
  const [sharedSettings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  // Микрофон у каждого устройства свой: усиление и пороги берём из профиля в этом браузере
  const [micInput, setMicInput] = useState(loadLastInput);
  const [micProfileVersion, setMicProfileVersion] = useState(0);
  const [calibrating, setCalibrating] = useState(false);
  const [calibrationHintHidden, setCalibrationHintHidden] = useState(false);
  const micProfile = useMemo(
    () => loadMicProfile(micInput, sharedSettings.guitarType),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- версия меняется при записи профиля
    [micInput, sharedSettings.guitarType, micProfileVersion]
  );
  const settings = useMemo(
    () => applyMicProfile(sharedSettings, micProfile),
    [sharedSettings, micProfile]
  );
  const [stats, setStats] = useState<ProgressStats | null>(null);
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [diaryEntries, setDiaryEntries] = useState<DiaryEntry[]>([]);
  const [customSongs, setCustomSongs] = useState<Lesson[]>([]);
  const [customChordSongs, setCustomChordSongs] = useState<ChordSong[]>([]);
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [targetLessonId, setTargetLessonId] = useState<string | null>(null);
  const [quick10Trigger, setQuick10Trigger] = useState(0);
  const [tunerModalOpen, setTunerModalOpen] = useState(false);
  const [isGuitarTuned, setIsGuitarTuned] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('guitarlearn_tuned') === '1';
    } catch {
      return false;
    }
  });
  const settingsRequestRef = useRef(0);
  const pendingStartActionRef = useRef<(() => void) | null>(null);
  const lastLearnTabRef = useRef<TabId>('journey');
  const lastToolsTabRef = useRef<TabId>('tuner');
  const lastSongsTabRef = useRef<TabId>('karaoke');

  const listenSettings = useMemo(
    () => (calibrating ? { ...settings, ...CALIBRATION_LISTEN, monitorEnabled: false } : settings),
    [calibrating, settings]
  );
  const audio = useAudioEngine(listenSettings);
  useKeepScreenAwake(audio.connected);
  // Во время калибровки уроки и игры под окном не должны принимать её ноты за игру
  const playFrame = calibrating ? EMPTY_FRAME : audio.frame;

  useEffect(() => {
    if (!audio.inputLabel) return;
    setMicInput(audio.inputLabel);
    saveLastInput(audio.inputLabel);
  }, [audio.inputLabel]);

  const navigateToTab = useCallback((tab: TabId) => {
    const sec = getSectionForTab(tab);
    if (sec === 'learn') lastLearnTabRef.current = tab;
    if (sec === 'tools') lastToolsTabRef.current = tab;
    if (sec === 'songs') lastSongsTabRef.current = tab;
    setActiveTab(tab);
  }, []);

  const navigateToSection = useCallback((sec: Exclude<SectionId, 'settings'>) => {
    if (sec === 'learn') {
      setActiveTab(lastLearnTabRef.current);
    } else if (sec === 'tools') {
      setActiveTab(lastToolsTabRef.current);
    } else if (sec === 'songs') {
      setActiveTab(lastSongsTabRef.current);
    } else {
      setActiveTab('progress');
    }
  }, []);

  const refreshData = useCallback(async () => {
    const settingsRequest = settingsRequestRef.current;
    try {
      const [s, st, recs, songs, info, diary, kSongs] = await Promise.all([
        api.getSettings(),
        api.getStats(),
        api.listRecordings(),
        api.listCustomSongs(),
        api.getServerInfo(),
        api.listDiary().catch(() => [] as DiaryEntry[]),
        api.listChordSongs().catch(() => [] as ChordSong[]),
      ]);
      // Пока шёл запрос, настройки могли изменить: старый ответ не должен их вернуть назад
      if (settingsRequest === settingsRequestRef.current) setSettings(s);
      setStats(st);
      setRecordings(recs);
      setCustomSongs(songs);
      setServerInfo(info);
      setDiaryEntries(diary);
      setCustomChordSongs(kSongs);
    } catch (err) {
      console.error('Failed to load initial data from server:', err);
    }
  }, []);

  // Движок обновляет App 30–40 раз в секунду: колбэки детей должны сохранять ссылку
  const refreshInBackground = useCallback(() => void refreshData(), [refreshData]);
  const startAudio = audio.start;
  const connectAudio = useCallback(() => void startAudio(), [startAudio]);

  useEffect(() => {
    api
      .getAuthStatus()
      .then((status) => {
        setAuthStatus(status);
        if (status.authenticated) {
          void refreshData();
        }
      })
      .catch(() => {
        setAuthStatus({ setupRequired: false, authenticated: false, username: null });
      });
  }, [refreshData]);

  const handleLogout = useCallback(async () => {
    audio.stop();
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setAuthStatus({ setupRequired: false, authenticated: false, username: null });
  }, [audio]);

  const { guitarType } = sharedSettings;
  const handleUpdateSettings = useCallback(async (patch: Partial<UserSettings>) => {
    const request = ++settingsRequestRef.current;
    if (
      patch.tuningPreset !== undefined ||
      patch.capoFret !== undefined ||
      patch.guitarType !== undefined
    ) {
      // Строй изменился: прежняя настройка струн больше не подходит
      setIsGuitarTuned(false);
      try {
        sessionStorage.removeItem('guitarlearn_tuned');
      } catch {
        // ignore
      }
    }
    // До первого включения микрофона вход неизвестен: тогда всё сохраняем как общее
    const { shared, mic } = micInput ? splitSettingsPatch(patch) : { shared: patch, mic: {} };
    if (Object.keys(mic).length > 0) {
      saveMicProfile(micInput, guitarType, mic);
      setMicProfileVersion((v) => v + 1);
    }
    if (Object.keys(shared).length === 0) return;
    setSettings((prev) => ({ ...prev, ...shared }));
    try {
      const saved = await api.saveSettings(shared);
      if (request === settingsRequestRef.current) setSettings(saved);
    } catch (err) {
      console.error('Failed to persist settings:', err);
    }
  }, [micInput, guitarType]);

  const handleCalibrated = useCallback(
    (result: CalibrationResult) => {
      saveMicProfile(micInput, guitarType, {
        ...result.tuning,
        quality: result.quality,
        calibratedAt: new Date().toISOString(),
      });
      setMicProfileVersion((v) => v + 1);
    },
    [micInput, guitarType]
  );
  const openCalibration = useCallback(() => {
    setCalibrating(true);
    void startAudio();
  }, [startAudio]);
  const closeCalibration = useCallback(() => setCalibrating(false), []);

  const handleSelectGuitarType = useCallback(
    async (guitarType: GuitarType) => {
      const presetPatch = INSTRUMENT_PRESETS[guitarType].settingsPatch;
      await handleUpdateSettings(presetPatch);
    },
    [handleUpdateSettings]
  );

  const activePreset = INSTRUMENT_PRESETS[settings.guitarType];
  const activeTuningMeta = TUNING_PRESETS[settings.tuningPreset || 'standard'] ?? TUNING_PRESETS.standard;
  const effectiveOffset = getEffectiveTuning(settings);
  const effectiveTuningLabel = [
    settings.tuningPreset && settings.tuningPreset !== 'standard'
      ? activeTuningMeta.shortLabel
      : activePreset.tuningLabel,
    settings.capoFret > 0 ? `Капо ${settings.capoFret}` : '',
  ]
    .filter(Boolean)
    .join(' • ');
  const activeSection = getSectionForTab(activeTab);
  const isPlayingScreen =
    activeSection === 'learn' || activeSection === 'tools' || activeTab === 'karaoke';

  const markTunedAndResume = useCallback(() => {
    setIsGuitarTuned(true);
    try {
      sessionStorage.setItem('guitarlearn_tuned', '1');
    } catch {
      // ignore storage errors
    }
    setTunerModalOpen(false);
    const nextAction = pendingStartActionRef.current;
    pendingStartActionRef.current = null;
    nextAction?.();
  }, []);

  const handleBeforeStartPractice = useCallback(
    (proceed: () => void) => {
      if (isGuitarTuned) {
        proceed();
        return;
      }
      pendingStartActionRef.current = proceed;
      if (!audio.connected) {
        void audio.start();
      }
      setTunerModalOpen(true);
    },
    [isGuitarTuned, audio]
  );

  const handleOpenTuneWizard = useCallback(() => {
    pendingStartActionRef.current = null;
    if (!audio.connected) {
      void audio.start();
    }
    setTunerModalOpen(true);
  }, [audio]);

  const allLessons = useMemo(
    () => [...BUILTIN_LESSONS, ...STARTER_SONGBOOK, ...customSongs],
    [customSongs]
  );

  const handleOpenCustomLesson = (lessonId: string) => {
    setTargetLessonId(lessonId);
    navigateToTab('lessons');
  };

  if (!authStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-400">
        Загрузка GuitarLearn...
      </div>
    );
  }

  if (authStatus.setupRequired || !authStatus.authenticated) {
    return (
      <AuthGate
        setupRequired={authStatus.setupRequired}
        onAuthenticated={(nextStatus) => {
          setAuthStatus(nextStatus);
          void refreshData();
        }}
      />
    );
  }

  const activeSubtabs =
    activeSection === 'learn'
      ? LEARN_SUBTABS
      : activeSection === 'tools'
        ? TOOLS_SUBTABS
        : activeSection === 'songs'
          ? SONGS_SUBTABS
          : null;

  return (
    <div className="min-h-screen flex flex-col app-shell">
      {/* Clean, zero-overflow Top Navbar (only 4 primary sections + Settings/Logout icons!) */}
      <header className="app-header z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-xl">
        <div className="mx-auto max-w-7xl px-3 sm:px-6 h-15 flex items-center justify-between gap-3">
          {/* Brand Logo */}
          <button
            onClick={() => navigateToTab('lessons')}
            className="flex items-center gap-2.5 shrink-0 text-left cursor-pointer group"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-sky-500 text-slate-950 shadow-lg shadow-emerald-500/20 group-hover:scale-105 transition">
              <Guitar className="w-5 h-5" />
            </div>
            <div>
              <div className="text-base font-black tracking-tight text-white leading-none">
                GuitarLearn
              </div>
              <div className="hidden sm:max-md:block lg:block text-[10px] font-medium text-slate-400 mt-0.5">
                {activePreset.shortLabel} • {activePreset.tuningLabel}
              </div>
            </div>
          </button>

          {/* Desktop & Tablet Primary Navigation (4 clean tabs — fits effortlessly with zero scroll!) */}
          <nav className="hidden md:flex items-center gap-1 rounded-2xl border border-slate-800/90 bg-slate-900/70 p-1">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => navigateToSection(item.id)}
                  className={`inline-flex items-center gap-2 rounded-xl px-3 lg:px-4 py-2 text-xs lg:text-sm font-bold transition cursor-pointer ${
                    isActive
                      ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/25'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                  }`}
                >
                  <Icon className="hidden lg:block w-4 h-4" />
                  <span>{item.label}</span>
                  {item.id === 'songs' && (
                    <span
                      className={`hidden lg:inline rounded-md px-1.5 py-0.5 text-[10px] font-black ${
                        isActive
                          ? 'bg-slate-950/20 text-slate-950'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {STARTER_SONGBOOK.length + customSongs.length + BUILTIN_KARAOKE_SONGS.length + customChordSongs.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Utility Controls: Settings & Logout */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setActiveTab('settings')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition cursor-pointer border ${
                activeSection === 'settings'
                  ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                  : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-700'
              }`}
              title="Настройки гитары, микрофона, ИИ и сертификатов"
            >
              <Settings className="w-4 h-4" />
              <span className="hidden lg:inline">Настройки</span>
            </button>

            <button
              onClick={() => void handleLogout()}
              className="inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900/70 p-2 text-slate-400 hover:text-rose-300 hover:border-rose-500/40 transition cursor-pointer"
              title="Выйти из аккаунта"
              aria-label="Выйти из аккаунта"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Contextual Sub-Navigation Bar (for Обучение or Инструменты) — clean, centered, zero overflow */}
        {activeSubtabs && (
          <div className="border-t border-slate-800/70 bg-slate-950/60">
            <div className="mx-auto max-w-7xl px-3 sm:px-6 py-2 flex items-center justify-center md:justify-start gap-1.5 sm:gap-2 flex-wrap">
              {activeSubtabs.map((sub) => {
                const Icon = sub.icon;
                const isActive = activeTab === sub.id;
                return (
                  <button
                    key={sub.id}
                    onClick={() => navigateToTab(sub.id)}
                    className={`inline-flex items-center gap-2 rounded-xl px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition cursor-pointer border ${
                      isActive
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 shadow-sm shadow-emerald-950/50'
                        : 'border-transparent text-slate-400 hover:text-slate-100 hover:bg-slate-900/80'
                    }`}
                    title={sub.hint}
                  >
                    <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    <span>{sub.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-3 sm:px-6 py-4 sm:py-5 space-y-4">
        {/* AudioBar: Full interactive bar on playing screens, slim status pill on non-playing screens */}
        <AudioBar
          connected={audio.connected}
          connecting={audio.connecting}
          error={audio.error}
          devices={audio.devices}
          selectedDeviceId={audio.selectedDeviceId}
          frame={audio.frame}
          settings={settings}
          onConnect={connectAudio}
          onDisconnect={audio.stop}
          onSelectDevice={(id) => void audio.switchDevice(id)}
          onSelectGuitarType={(gt) => void handleSelectGuitarType(gt)}
          onUpdateSettings={handleUpdateSettings}
          isGuitarTuned={isGuitarTuned}
          rawAudioVerified={audio.rawAudioVerified}
          onOpenTuneWizard={handleOpenTuneWizard}
          calibrated={Boolean(micProfile?.calibratedAt)}
          onOpenCalibration={openCalibration}
          compact={!isPlayingScreen}
        />

        {audio.connected &&
          isPlayingScreen &&
          !micProfile?.calibratedAt &&
          !calibrationHintHidden && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-100">
              <span className="flex-1 min-w-52">
                Микрофон на этом устройстве ещё не откалиброван. Полминуты — и ноты будут
                распознаваться точнее.
              </span>
              <div className="flex gap-2">
                <button
                  onClick={openCalibration}
                  className="rounded-xl bg-sky-400 px-3 py-2 font-bold text-slate-950 hover:bg-sky-300 cursor-pointer"
                >
                  Откалибровать
                </button>
                <button
                  onClick={() => setCalibrationHintHidden(true)}
                  className="rounded-xl px-3 py-2 font-semibold text-sky-200 hover:bg-sky-500/15 cursor-pointer"
                >
                  Позже
                </button>
              </div>
            </div>
          )}

        {activeTab === 'journey' && (
          <JourneyView
            stats={stats}
            settings={settings}
            quick10Trigger={quick10Trigger}
            onOpenLesson={handleOpenCustomLesson}
            onNavigateTab={(t) => navigateToTab(t)}
            onOpenTuneWizard={handleOpenTuneWizard}
          />
        )}

        {activeTab === 'lessons' && (
          <PracticeView
            lessons={allLessons}
            stats={stats}
            completedLessonIds={stats?.completedLessonIds ?? []}
            initialLessonId={targetLessonId}
            frame={playFrame}
            connected={audio.connected}
            isRecording={audio.isRecording}
            settings={settings}
            onConnect={connectAudio}
            onStartRecording={audio.startRecording}
            onStopRecording={audio.stopRecording}
            onSessionSaved={refreshInBackground}
            onNavigateTab={(t) => navigateToTab(t)}
            onBeforeStart={handleBeforeStartPractice}
            onUpdateSettings={handleUpdateSettings}
          />
        )}

        {activeTab === 'notes' && (
          <NoteTrainerView
            frame={playFrame}
            connected={audio.connected}
            settings={settings}
            onConnect={connectAudio}
            onSessionSaved={refreshInBackground}
          />
        )}

        {activeTab === 'speed' && (
          <SpeedTrainerView
            bestBpmByLesson={stats?.bestBpmByLesson ?? NO_BEST_BPM}
            frame={playFrame}
            connected={audio.connected}
            settings={settings}
            onConnect={connectAudio}
            onSessionSaved={refreshInBackground}
            onBeforeStart={handleBeforeStartPractice}
          />
        )}

        {activeTab === 'chords' && (
          <ChordTrainerView
            frame={playFrame}
            connected={audio.connected}
            settings={settings}
            onConnect={connectAudio}
            onSessionSaved={refreshInBackground}
          />
        )}

        {activeTab === 'ear' && (
          <EarTrainingView
            frame={playFrame}
            connected={audio.connected}
            settings={settings}
            onConnect={connectAudio}
            onSessionSaved={refreshInBackground}
          />
        )}

        {activeTab === 'arcade' && (
          <ArcadeGamesView
            frame={playFrame}
            connected={audio.connected}
            settings={settings}
            onConnect={connectAudio}
            onSessionSaved={refreshInBackground}
          />
        )}

        {activeTab === 'metronome' && (
          <MetronomeView
            frame={playFrame}
            connected={audio.connected}
            settings={settings}
            onConnect={connectAudio}
            onUpdateSettings={handleUpdateSettings}
          />
        )}

        {activeTab === 'tuner' && (
          <TunerView
            frame={playFrame}
            connected={audio.connected}
            onConnect={connectAudio}
            referenceVolume={settings.referenceVolume}
            synthTimbre={activePreset.synthTimbre}
            semitoneOffset={activePreset.tuningOffset + (settings.capoFret || 0)}
            tuningPreset={settings.tuningPreset || 'standard'}
            tuningLabel={effectiveTuningLabel}
            capoFret={settings.capoFret || 0}
            onOpenGuidedWizard={handleOpenTuneWizard}
          />
        )}

        {activeTab === 'freeplay' && (
          <FreePlayView
            frame={playFrame}
            connected={audio.connected}
            isRecording={audio.isRecording}
            settings={settings}
            onConnect={connectAudio}
            onStartRecording={audio.startRecording}
            onStopRecording={audio.stopRecording}
            onRecordingSaved={refreshInBackground}
          />
        )}

        {activeTab === 'posture' && (
          <PostureCoachView
            frame={playFrame}
            connected={audio.connected}
            settings={settings}
            onConnectMic={connectAudio}
          />
        )}

        {activeTab === 'karaoke' && (
          <KaraokeView
            customChordSongs={customChordSongs}
            frame={playFrame}
            connected={audio.connected}
            settings={settings}
            effectiveOffset={effectiveOffset}
            onConnect={connectAudio}
            onSongsChanged={refreshInBackground}
          />
        )}

        {activeTab === 'songs' && (
          <SongsView
            starterSongs={STARTER_SONGBOOK}
            customSongs={customSongs}
            completedLessonIds={stats?.completedLessonIds ?? []}
            settings={settings}
            onSongsChanged={refreshInBackground}
            onPracticeLesson={handleOpenCustomLesson}
          />
        )}

        {activeTab === 'progress' && (
          <ProgressView
            stats={stats}
            recordings={recordings}
            diaryEntries={diaryEntries}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onRefresh={refreshInBackground}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            serverInfo={serverInfo}
            username={authStatus.username}
            onSelectGuitarType={(gt) => void handleSelectGuitarType(gt)}
            onUpdateSettings={handleUpdateSettings}
            onLogout={() => void handleLogout()}
            micInput={micInput}
            calibratedAt={micProfile?.calibratedAt}
            onOpenCalibration={openCalibration}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (4 big thumb-friendly tabs on phones) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-800/90 bg-slate-950/95 backdrop-blur-xl px-2 pt-1.5 app-bottom-nav">
        <div className="grid grid-cols-4 gap-1 max-w-md mx-auto">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigateToSection(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-bold transition cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Animated Interactive Mentor Mascot («Маэстро Струна») */}
      <AnimatedCoach
        stats={stats}
        settings={settings}
        onStartQuick10Min={() => {
          navigateToTab('journey');
          setQuick10Trigger((n) => n + 1);
        }}
        onOpenJourney={() => navigateToTab('journey')}
        onOpenArcade={() => navigateToTab('arcade')}
        onOpenDiary={() => navigateToTab('progress')}
      />

      {calibrating && (
        <MicCalibrationModal
          frame={audio.frame}
          connected={audio.connected}
          connecting={audio.connecting}
          error={audio.error}
          inputLabel={micInput}
          inputProcessed={audio.inputProcessed}
          settings={sharedSettings}
          onConnect={connectAudio}
          onComplete={handleCalibrated}
          onClose={closeCalibration}
        />
      )}

      <PrePracticeTunerModal
        open={tunerModalOpen}
        frame={playFrame}
        connected={audio.connected}
        referenceVolume={settings.referenceVolume}
        synthTimbre={activePreset.synthTimbre}
        semitoneOffset={activePreset.tuningOffset + (settings.capoFret || 0)}
        tuningPreset={settings.tuningPreset || 'standard'}
        tuningLabel={effectiveTuningLabel}
        capoFret={settings.capoFret || 0}
        onConnect={connectAudio}
        onComplete={markTunedAndResume}
        onSkip={markTunedAndResume}
        onClose={() => {
          pendingStartActionRef.current = null;
          setTunerModalOpen(false);
        }}
      />
    </div>
  );
}

export default App;
