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
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type AuthStatus,
  type GuitarType,
  type Lesson,
  type ProgressStats,
  type RecordingItem,
  type ServerInfo,
  type UserSettings,
} from '../../shared/types';
import { api } from './api/client';
import { useAudioEngine } from './audio/useAudioEngine';
import { INSTRUMENT_PRESETS } from './audio/instrumentPresets';
import { BUILTIN_LESSONS } from './data/curriculum';
import { STARTER_SONGBOOK } from './data/songbook';
import { AudioBar } from './components/AudioBar';
import { TunerView } from './components/TunerView';
import { MetronomeView } from './components/MetronomeView';
import { PracticeView } from './components/PracticeView';
import { SpeedTrainerView } from './components/SpeedTrainerView';
import { ChordTrainerView } from './components/ChordTrainerView';
import { FreePlayView } from './components/FreePlayView';
import { EarTrainingView } from './components/EarTrainingView';
import { ProgressView } from './components/ProgressView';
import { SongsView } from './components/SongsView';
import { SettingsView } from './components/SettingsView';
import { PrePracticeTunerModal } from './components/PrePracticeTunerModal';
import { AuthGate } from './components/AuthGate';

type TabId =
  | 'lessons'
  | 'speed'
  | 'chords'
  | 'metronome'
  | 'ear'
  | 'tuner'
  | 'freeplay'
  | 'progress'
  | 'songs'
  | 'settings';

const TABS: {
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'lessons', label: 'Уроки', icon: BookOpen },
  { id: 'speed', label: 'Скорость', icon: Zap },
  { id: 'chords', label: 'Аккорды', icon: Layers },
  { id: 'metronome', label: 'Метроном', icon: Timer },
  { id: 'ear', label: 'Слух', icon: Ear },
  { id: 'tuner', label: 'Тюнер', icon: Gauge },
  { id: 'freeplay', label: 'Свободно', icon: Waves },
  { id: 'songs', label: 'Песни / GP', icon: Music },
  { id: 'progress', label: 'Прогресс', icon: BarChart3 },
  { id: 'settings', label: 'Настройки', icon: Settings },
];

export function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('lessons');
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState<ProgressStats | null>(null);
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [customSongs, setCustomSongs] = useState<Lesson[]>([]);
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [targetLessonId, setTargetLessonId] = useState<string | null>(null);
  const [tunerModalOpen, setTunerModalOpen] = useState(false);
  const [isGuitarTuned, setIsGuitarTuned] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('guitarlearn_tuned') === '1';
    } catch {
      return false;
    }
  });
  const pendingStartActionRef = useRef<(() => void) | null>(null);

  const audio = useAudioEngine(settings);

  const refreshData = useCallback(async () => {
    try {
      const [s, st, recs, songs, info] = await Promise.all([
        api.getSettings(),
        api.getStats(),
        api.listRecordings(),
        api.listCustomSongs(),
        api.getServerInfo(),
      ]);
      setSettings(s);
      setStats(st);
      setRecordings(recs);
      setCustomSongs(songs);
      setServerInfo(info);
    } catch (err) {
      console.error('Failed to load initial data from server:', err);
    }
  }, []);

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

  const handleUpdateSettings = useCallback(async (patch: Partial<UserSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    try {
      const saved = await api.saveSettings(patch);
      setSettings(saved);
    } catch (err) {
      console.error('Failed to persist settings:', err);
    }
  }, []);

  const handleSelectGuitarType = useCallback(
    async (guitarType: GuitarType) => {
      const presetPatch = INSTRUMENT_PRESETS[guitarType].settingsPatch;
      setIsGuitarTuned(false);
      try {
        sessionStorage.removeItem('guitarlearn_tuned');
      } catch {
        // ignore
      }
      await handleUpdateSettings(presetPatch);
    },
    [handleUpdateSettings]
  );

  const activePreset = INSTRUMENT_PRESETS[settings.guitarType];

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
    setActiveTab('lessons');
  };

  // Auth Gate: first-run admin setup or login screen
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

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-xl">
        <div className="mx-auto max-w-7xl px-3 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-sky-500 text-slate-950 shadow-lg shadow-emerald-500/20">
              <Guitar className="w-5 h-5" />
            </div>
            <div className="hidden md:block">
              <div className="text-base font-black tracking-tight text-white leading-none">
                GuitarLearn
              </div>
              <div className="text-[10px] font-medium text-slate-400 mt-0.5">
                Учитель и тренажёр гитары
              </div>
            </div>
          </div>

          <nav className="flex items-center gap-1 overflow-x-auto py-1">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition cursor-pointer ${
                    isActive
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="hidden sm:inline">{tab.label}</span>
                </button>
              );
            })}
            <button
              onClick={() => void handleLogout()}
              className="ml-1 inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-400 hover:text-rose-300 hover:bg-slate-900 transition cursor-pointer shrink-0"
              title="Выйти из аккаунта"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-3 sm:px-6 py-4 sm:py-6 space-y-5">
        <AudioBar
          connected={audio.connected}
          connecting={audio.connecting}
          error={audio.error}
          devices={audio.devices}
          selectedDeviceId={audio.selectedDeviceId}
          frame={audio.frame}
          settings={settings}
          onConnect={() => void audio.start()}
          onDisconnect={audio.stop}
          onSelectDevice={(id) => void audio.switchDevice(id)}
          onSelectGuitarType={(gt) => void handleSelectGuitarType(gt)}
          onUpdateSettings={handleUpdateSettings}
          isGuitarTuned={isGuitarTuned}
          rawAudioVerified={audio.rawAudioVerified}
          onOpenTuneWizard={handleOpenTuneWizard}
        />

        {activeTab === 'lessons' && (
          <PracticeView
            lessons={allLessons}
            stats={stats}
            completedLessonIds={stats?.completedLessonIds ?? []}
            initialLessonId={targetLessonId}
            frame={audio.frame}
            connected={audio.connected}
            isRecording={audio.isRecording}
            settings={settings}
            onConnect={() => void audio.start()}
            onStartRecording={audio.startRecording}
            onStopRecording={audio.stopRecording}
            onSessionSaved={() => void refreshData()}
            onNavigateTab={(t) => setActiveTab(t)}
            onBeforeStart={handleBeforeStartPractice}
          />
        )}

        {activeTab === 'speed' && (
          <SpeedTrainerView
            bestBpmByLesson={stats?.bestBpmByLesson ?? {}}
            frame={audio.frame}
            connected={audio.connected}
            settings={settings}
            onConnect={() => void audio.start()}
            onSessionSaved={() => void refreshData()}
            onBeforeStart={handleBeforeStartPractice}
          />
        )}

        {activeTab === 'chords' && (
          <ChordTrainerView
            frame={audio.frame}
            connected={audio.connected}
            settings={settings}
            onConnect={() => void audio.start()}
            onSessionSaved={() => void refreshData()}
          />
        )}

        {activeTab === 'metronome' && (
          <MetronomeView
            frame={audio.frame}
            connected={audio.connected}
            settings={settings}
            onConnect={() => void audio.start()}
            onUpdateSettings={handleUpdateSettings}
          />
        )}

        {activeTab === 'ear' && (
          <EarTrainingView
            frame={audio.frame}
            connected={audio.connected}
            settings={settings}
            onConnect={() => void audio.start()}
            onSessionSaved={() => void refreshData()}
          />
        )}

        {activeTab === 'tuner' && (
          <TunerView
            frame={audio.frame}
            connected={audio.connected}
            onConnect={() => void audio.start()}
            referenceVolume={settings.referenceVolume}
            synthTimbre={activePreset.synthTimbre}
            semitoneOffset={activePreset.tuningOffset}
            tuningLabel={activePreset.tuningLabel}
            onOpenGuidedWizard={handleOpenTuneWizard}
          />
        )}

        {activeTab === 'freeplay' && (
          <FreePlayView
            frame={audio.frame}
            connected={audio.connected}
            isRecording={audio.isRecording}
            settings={settings}
            onConnect={() => void audio.start()}
            onStartRecording={audio.startRecording}
            onStopRecording={audio.stopRecording}
            onRecordingSaved={() => void refreshData()}
          />
        )}

        {activeTab === 'songs' && (
          <SongsView
            starterSongs={STARTER_SONGBOOK}
            customSongs={customSongs}
            completedLessonIds={stats?.completedLessonIds ?? []}
            settings={settings}
            onSongsChanged={() => void refreshData()}
            onPracticeLesson={handleOpenCustomLesson}
          />
        )}

        {activeTab === 'progress' && (
          <ProgressView
            stats={stats}
            recordings={recordings}
            onRefresh={() => void refreshData()}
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
          />
        )}
      </main>

      <PrePracticeTunerModal
        open={tunerModalOpen}
        frame={audio.frame}
        connected={audio.connected}
        referenceVolume={settings.referenceVolume}
        synthTimbre={activePreset.synthTimbre}
        semitoneOffset={activePreset.tuningOffset}
        tuningLabel={activePreset.tuningLabel}
        onConnect={() => void audio.start()}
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
