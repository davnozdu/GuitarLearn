import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Square,
  Hand,
  Volume2,
  TrendingUp,
  VolumeX,
  Mic,
  Activity,
  Drum,
} from 'lucide-react';
import type { UserSettings } from '../../../shared/types';
import type { PitchFrame } from '../audio/pitchEngine';
import { DRUM_PATTERNS, type DrumPatternId } from '../audio/drumGrooves';
import {
  PrecisionMetronome,
  getTempoMarking,
  type BeatLevel,
  type ClickTimbre,
  type MetronomeTickEvent,
  type Subdivision,
} from '../audio/metronomeClock';

interface MetronomeViewProps {
  frame: PitchFrame;
  connected: boolean;
  settings: UserSettings;
  onConnect: () => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
}

const TIME_SIGNATURES: { label: string; beats: number; desc: string }[] = [
  { label: '2/4', beats: 2, desc: 'Марш / быстрый' },
  { label: '3/4', beats: 3, desc: 'Вальс' },
  { label: '4/4', beats: 4, desc: 'Стандарт' },
  { label: '6/8', beats: 6, desc: 'Баллада / блюз' },
];

const SUBDIVISIONS: { value: Subdivision; label: string; hint: string }[] = [
  { value: 1, label: '♩ 1/4', hint: 'Четверти' },
  { value: 2, label: '♫ 1/8', hint: 'Восьмые' },
  { value: 3, label: '³ 1/8T', hint: 'Триоли' },
  { value: 4, label: '♬ 1/16', hint: 'Шестнадцатые' },
];

const TIMBRES: { value: ClickTimbre; label: string }[] = [
  { value: 'woodblock', label: 'Дерево' },
  { value: 'mechanical', label: 'Механический' },
  { value: 'drum', label: 'Ударные' },
  { value: 'digital', label: 'Цифровой' },
];

interface RhythmHit {
  deltaMs: number;
  grade: 'perfect' | 'close' | 'off';
  id: number;
}

export const MetronomeView: React.FC<MetronomeViewProps> = ({
  frame,
  connected,
  settings,
  onConnect,
  onUpdateSettings,
}) => {
  const [bpm, setBpm] = useState(settings.defaultBpm || 80);
  const [beatsPerBar, setBeatsPerBar] = useState(4);
  const [beatLevels, setBeatLevels] = useState<BeatLevel[]>([2, 1, 1, 1]);
  const [subdivision, setSubdivision] = useState<Subdivision>(1);
  const [timbre, setTimbre] = useState<ClickTimbre>('woodblock');
  const [groovePattern, setGroovePattern] = useState<DrumPatternId>('click');
  const [muteEvery4thBar, setMuteEvery4thBar] = useState(false);
  const [autoAccelBars, setAutoAccelBars] = useState(0); // 0 = off, 4, 8
  const [autoAccelStep, setAutoAccelStep] = useState(4);

  const [running, setRunning] = useState(false);
  const [tick, setTick] = useState<MetronomeTickEvent | null>(null);
  const [rhythmHits, setRhythmHits] = useState<RhythmHit[]>([]);

  const tapTimesRef = useRef<number[]>([]);
  const prevRmsRef = useRef<number>(0);
  const lastOnsetMsRef = useRef<number>(0);
  const hitIdRef = useRef<number>(0);
  const metroRef = useRef<PrecisionMetronome | null>(null);

  // Initialize precision metronome instance
  useEffect(() => {
    const metro = new PrecisionMetronome(
      {
        bpm,
        beatsPerBar,
        subdivision,
        beatLevels,
        timbre,
        groovePattern,
        volume: settings.metronomeVolume,
        muteEvery4thBar,
        autoAccelBars,
        autoAccelStep,
      },
      (ev) => setTick(ev),
      (nextBpm) => setBpm(nextBpm)
    );
    metroRef.current = metro;
    return () => {
      metro.dispose();
      metroRef.current = null;
    };
  }, []);

  // Push config changes live without stopping playback
  useEffect(() => {
    metroRef.current?.updateConfig({
      bpm,
      beatsPerBar,
      subdivision,
      beatLevels,
      timbre,
      groovePattern,
      volume: settings.metronomeVolume,
      muteEvery4thBar,
      autoAccelBars,
      autoAccelStep,
    });
  }, [
    bpm,
    beatsPerBar,
    subdivision,
    beatLevels,
    timbre,
    groovePattern,
    settings.metronomeVolume,
    muteEvery4thBar,
    autoAccelBars,
    autoAccelStep,
  ]);

  // Real-time pluck onset detection to evaluate rhythm precision against metronome beat!
  useEffect(() => {
    const rms = frame.rms;
    const prevRms = prevRmsRef.current;
    prevRmsRef.current = rms;

    if (!running || !connected || !metroRef.current) return;

    const now = frame.timestamp || performance.now();
    const minInterval = Math.max(140, ((60 / bpm) * 1000) * 0.45);
    const onsetThreshold = Math.max(settings.noiseGate * 1.45, 0.02);

    // Detect sharp attack rise from guitar pluck / strum
    if (
      rms > onsetThreshold &&
      rms > prevRms * 1.45 &&
      now - lastOnsetMsRef.current > minInterval
    ) {
      lastOnsetMsRef.current = now;
      const deltaMs = metroRef.current.getDeltaFromNearestBeatMs(now);
      if (deltaMs !== null) {
        const abs = Math.abs(deltaMs);
        const grade: RhythmHit['grade'] =
          abs <= 45 ? 'perfect' : abs <= 90 ? 'close' : 'off';
        hitIdRef.current += 1;
        setRhythmHits((prev) => [...prev.slice(-15), { deltaMs, grade, id: hitIdRef.current }]);
      }
    }
  }, [frame, running, connected, bpm, settings.noiseGate]);

  const toggleRun = () => {
    if (running) {
      metroRef.current?.stop();
      setRunning(false);
      setTick(null);
    } else {
      setRhythmHits([]);
      metroRef.current?.start();
      setRunning(true);
    }
  };

  const handleTimeSigChange = (beats: number) => {
    setBeatsPerBar(beats);
    const nextLevels: BeatLevel[] = Array.from({ length: beats }, (_, i) =>
      i === 0 ? 2 : beats === 6 && i === 3 ? 2 : 1
    );
    setBeatLevels(nextLevels);
  };

  const cycleBeatLevel = (idx: number) => {
    setBeatLevels((prev) =>
      prev.map((lvl, i) => (i === idx ? (((lvl + 1) % 3) as BeatLevel) : lvl))
    );
  };

  const handleTapTempo = () => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2500);
    recent.push(now);
    tapTimesRef.current = recent.slice(-6);

    if (recent.length >= 2) {
      let sum = 0;
      for (let i = 1; i < recent.length; i++) {
        sum += recent[i] - recent[i - 1];
      }
      const avgMs = sum / (recent.length - 1);
      const computed = Math.max(30, Math.min(240, Math.round(60000 / avgMs)));
      setBpm(computed);
    }
  };

  const tempoMark = useMemo(() => getTempoMarking(bpm), [bpm]);

  const rhythmAccuracyPct = useMemo(() => {
    if (rhythmHits.length === 0) return null;
    const score = rhythmHits.reduce(
      (acc, h) => acc + (h.grade === 'perfect' ? 1 : h.grade === 'close' ? 0.65 : 0.15),
      0
    );
    return Math.round((score / rhythmHits.length) * 100);
  }, [rhythmHits]);

  const latestHit = rhythmHits[rhythmHits.length - 1] ?? null;

  return (
    <div className="space-y-5">
      {/* Main Metronome Control Card */}
      <div className="rounded-3xl border border-slate-800 bg-slate-900/75 p-5 sm:p-6 shadow-xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-white">
              Студийный метроном и тренажёр ритма
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Точный Web Audio-метроном, выбор тембра клика, дробление долей и проверка попадания в долю через микрофон.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleTapTempo}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-100 hover:bg-slate-700 active:scale-95 transition cursor-pointer"
            >
              <Hand className="w-4 h-4 text-sky-400" />
              Tap Tempo
            </button>
            <button
              onClick={toggleRun}
              className={`inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-black transition cursor-pointer ${
                running
                  ? 'bg-rose-500/20 border border-rose-500/40 text-rose-200 hover:bg-rose-500/30'
                  : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/25'
              }`}
            >
              {running ? (
                <>
                  <Square className="w-4 h-4 fill-current" />
                  Стоп
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  Запустить
                </>
              )}
            </button>
          </div>
        </div>

        {/* Big BPM Display + Slider */}
        <div className="rounded-2xl border border-slate-800 bg-slate-950/75 p-5 text-center space-y-4">
          <div className="flex items-center justify-center gap-3 sm:gap-5">
            <button
              onClick={() => setBpm((b) => Math.max(30, b - 5))}
              className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              -5
            </button>
            <button
              onClick={() => setBpm((b) => Math.max(30, b - 1))}
              className="rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-base font-black text-white hover:bg-slate-800 cursor-pointer"
            >
              −
            </button>

            <div className="min-w-[140px]">
              <div className="text-5xl sm:text-6xl font-black font-mono text-white tracking-tight">
                {bpm}
              </div>
              <div className="text-xs font-semibold text-emerald-400 mt-0.5">
                BPM • {tempoMark.label}{' '}
                <span className="text-slate-400 font-normal">({tempoMark.ru})</span>
              </div>
            </div>

            <button
              onClick={() => setBpm((b) => Math.min(240, b + 1))}
              className="rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-base font-black text-white hover:bg-slate-800 cursor-pointer"
            >
              +
            </button>
            <button
              onClick={() => setBpm((b) => Math.min(240, b + 5))}
              className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              +5
            </button>
          </div>

          <input
            type="range"
            min={30}
            max={240}
            value={bpm}
            onChange={(e) => setBpm(Number(e.target.value))}
            className="w-full max-w-xl accent-emerald-400"
          />

          {/* Interactive Beat Lights (click each beat to cycle Accent / Normal / Mute!) */}
          <div className="pt-2">
            <div className="flex items-center justify-center gap-3 flex-wrap">
              {beatLevels.map((lvl, idx) => {
                const isActive = running && tick?.beatIndex === idx;
                const isMutedBar = Boolean(running && tick?.mutedBar);
                return (
                  <button
                    key={idx}
                    onClick={() => cycleBeatLevel(idx)}
                    className={`relative flex flex-col items-center justify-center h-16 w-16 sm:h-20 sm:w-20 rounded-2xl border-2 transition-all duration-75 cursor-pointer ${
                      isActive
                        ? isMutedBar
                          ? 'border-purple-400 bg-purple-500/25 scale-105'
                          : lvl === 2
                            ? 'border-amber-300 bg-amber-400 text-slate-950 scale-110 shadow-lg shadow-amber-400/40'
                            : lvl === 1
                              ? 'border-emerald-300 bg-emerald-400 text-slate-950 scale-105 shadow-lg shadow-emerald-400/35'
                              : 'border-slate-600 bg-slate-800 scale-100'
                        : lvl === 2
                          ? 'border-amber-500/50 bg-amber-500/10 text-amber-200'
                          : lvl === 1
                            ? 'border-slate-700 bg-slate-900 text-slate-200'
                            : 'border-slate-800 bg-slate-950 text-slate-600'
                    }`}
                    title="Кликните по доле, чтобы переключить: Акцент / Обычная / Тишина"
                  >
                    <span className="text-xl font-black">{idx + 1}</span>
                    <span className="text-[10px] font-semibold opacity-80">
                      {lvl === 2 ? 'Акцент' : lvl === 1 ? 'Доля' : 'Тихо'}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-500 mt-2">
              {running && tick?.mutedBar
                ? '🤫 Тихий такт — держите ритм самостоятельно!'
                : 'Нажмите на любую долю, чтобы переключить акцент / обычную / тишину.'}
            </p>
          </div>
        </div>

        {/* Drum Groove Strip (Live Web Audio Drum Synth) */}
        <div className="rounded-2xl border border-slate-800 bg-slate-950/65 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
              <Drum className="w-4 h-4 text-sky-400" />
              Живой барабанный грув (вместо сухого клика)
            </div>
            <span className="text-[11px] text-slate-400">
              {DRUM_PATTERNS.find((p) => p.id === groovePattern)?.description}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {DRUM_PATTERNS.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  setGroovePattern(p.id);
                  if (p.id !== 'click' && beatsPerBar !== 4) {
                    handleTimeSigChange(4);
                  }
                }}
                className={`rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                  groovePattern === p.id
                    ? 'border-sky-400 bg-sky-500/20 text-sky-200 shadow-md shadow-sky-500/10'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Settings Grid: Time Sig, Subdivision, Click Timbre, Volume & Trainers */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {/* Time signature */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
            <div className="font-bold text-slate-300">Размер такта</div>
            <div className="grid grid-cols-2 gap-1.5">
              {TIME_SIGNATURES.map((ts) => (
                <button
                  key={ts.label}
                  onClick={() => handleTimeSigChange(ts.beats)}
                  className={`rounded-lg border px-2.5 py-1.5 font-bold cursor-pointer transition ${
                    beatsPerBar === ts.beats
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {ts.label}
                </button>
              ))}
            </div>
          </div>

          {/* Subdivisions */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
            <div className="font-bold text-slate-300">Дробление долей</div>
            <div className="grid grid-cols-2 gap-1.5">
              {SUBDIVISIONS.map((sub) => (
                <button
                  key={sub.value}
                  onClick={() => setSubdivision(sub.value)}
                  className={`rounded-lg border px-2 py-1.5 font-semibold cursor-pointer transition ${
                    subdivision === sub.value
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                  title={sub.hint}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          </div>

          {/* Click Sound / Timbre */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
            <div className="font-bold text-slate-300 flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              Тембр клика и громкость
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {TIMBRES.map((t) => (
                <button
                  key={t.value}
                  onClick={() => setTimbre(t.value)}
                  className={`rounded-lg border px-2 py-1.5 font-semibold cursor-pointer transition ${
                    timbre === t.value
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={settings.metronomeVolume}
              onChange={(e) =>
                onUpdateSettings({ metronomeVolume: Number(e.target.value) })
              }
              className="w-full accent-emerald-400 mt-1"
            />
          </div>

          {/* Rhythm Trainers: Mute 4th bar + Auto-accelerate */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2.5">
            <div className="font-bold text-slate-300">Тренажёр чувства темпа</div>
            <label className="flex items-center gap-2 cursor-pointer text-slate-200">
              <input
                type="checkbox"
                checked={muteEvery4thBar}
                onChange={(e) => setMuteEvery4thBar(e.target.checked)}
                className="accent-purple-400"
              />
              <VolumeX className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              <span>Каждый 4-й такт без звука</span>
            </label>

            <div className="flex items-center gap-2">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <select
                value={autoAccelBars}
                onChange={(e) => setAutoAccelBars(Number(e.target.value))}
                className="flex-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-slate-200"
              >
                <option value={0}>Без авторазгона</option>
                <option value={4}>Ускорять каждые 4 такта</option>
                <option value={8}>Ускорять каждые 8 тактов</option>
              </select>
              {autoAccelBars > 0 && (
                <select
                  value={autoAccelStep}
                  onChange={(e) => setAutoAccelStep(Number(e.target.value))}
                  className="rounded-lg border border-slate-800 bg-slate-900 px-1.5 py-1 text-emerald-300 font-bold"
                >
                  <option value={2}>+2</option>
                  <option value={4}>+4</option>
                  <option value={6}>+6</option>
                </select>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Live Microphone Rhythm Checker Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-sky-400" />
            <div>
              <h3 className="text-base font-bold text-white">
                Проверка попадания в ритм (через микрофон / гитару)
              </h3>
              <p className="text-xs text-slate-400">
                Запустите метроном и играйте любую струну или аккорд в каждую долю — тренажёр измерит ровность вашей игры.
              </p>
            </div>
          </div>

          {!connected ? (
            <button
              onClick={onConnect}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5" />
              Включить микрофон
            </button>
          ) : (
            rhythmAccuracyPct !== null && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-1.5 text-sm font-black text-emerald-300">
                Ровность ритма: {rhythmAccuracyPct}%
              </div>
            )
          )}
        </div>

        {/* Live Timing Bar & Last 16 Hits History */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-amber-300">← Спешите (рано)</span>
            <span className="font-bold text-white">
              {!running
                ? 'Нажмите «Запустить» на метрономе'
                : !latestHit
                  ? 'Дёрните струну в такт клику...'
                  : latestHit.grade === 'perfect'
                    ? `✓ Точно в долю (${latestHit.deltaMs > 0 ? '+' : ''}${latestHit.deltaMs} мс)`
                    : latestHit.deltaMs < 0
                      ? `Рано на ${Math.abs(latestHit.deltaMs)} мс`
                      : `Позже на +${latestHit.deltaMs} мс`}
            </span>
            <span className="text-rose-300">Запаздываете (поздно) →</span>
          </div>

          {/* Visual timing dots */}
          <div className="flex items-center justify-center gap-2 min-h-[28px]">
            {rhythmHits.length === 0 ? (
              <span className="text-xs text-slate-500">
                Здесь появятся ваши последние 16 ударов по струне
              </span>
            ) : (
              rhythmHits.map((h) => (
                <div
                  key={h.id}
                  title={`${h.deltaMs > 0 ? '+' : ''}${h.deltaMs} мс`}
                  className={`h-6 w-6 rounded-full flex items-center justify-center text-[10px] font-black ${
                    h.grade === 'perfect'
                      ? 'bg-emerald-500 text-slate-950'
                      : h.grade === 'close'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-rose-500 text-white'
                  }`}
                >
                  {h.grade === 'perfect' ? '✓' : h.deltaMs < 0 ? '‹' : '›'}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
