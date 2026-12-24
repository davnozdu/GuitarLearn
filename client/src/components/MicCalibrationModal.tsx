import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Laptop,
  Mic,
  RotateCcw,
  SkipForward,
  Smartphone,
  Tablet,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { UserSettings } from '../../../shared/types';
import {
  MicCalibration,
  type CalibrationResult,
  type CalibrationState,
} from '../audio/micCalibration';
import {
  detectDeviceKind,
  isUsbInterface,
  isWirelessHeadset,
  type DeviceKind,
} from '../audio/micProfile';
import { getStringsForOffset } from '../audio/musicTheory';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import type { PitchFrame } from '../audio/pitchEngine';

interface MicCalibrationModalProps {
  frame: PitchFrame;
  connected: boolean;
  connecting: boolean;
  error: string | null;
  inputLabel: string;
  /** Система сама меняет громкость или чистит звук, и отключить это не удалось */
  inputProcessed: boolean;
  settings: UserSettings;
  onConnect: () => void;
  onComplete: (result: CalibrationResult) => void;
  onClose: () => void;
}

const DEVICE: Record<DeviceKind, { name: string; icon: typeof Laptop; placement: string }> = {
  phone: {
    name: 'телефон',
    icon: Smartphone,
    placement:
      'Положите телефон на стол в 30–50 см от гитары, нижним краем (там микрофон) к розетке. Не кладите его на гитару и не закрывайте микрофон чехлом.',
  },
  tablet: {
    name: 'планшет',
    icon: Tablet,
    placement:
      'Поставьте планшет на подставку в 40–60 см перед гитарой. Не закрывайте рукой край с микрофоном.',
  },
  computer: {
    name: 'компьютер',
    icon: Laptop,
    placement:
      'Сядьте в 40–70 см от экрана, розеткой гитары к ноутбуку. Если шумит вентилятор, отодвиньтесь или закройте лишние программы.',
  },
};

const QUALITY: Record<CalibrationResult['quality'], { title: string; className: string }> = {
  great: { title: 'Отлично слышу гитару', className: 'text-emerald-300' },
  good: { title: 'Слышу хорошо', className: 'text-emerald-300' },
  poor: { title: 'Слышу плохо — ноты могут теряться', className: 'text-amber-300' },
};

function buildAdvice(result: CalibrationResult, usb: boolean): string[] {
  const advice: string[] = [];
  if (result.clipping) {
    advice.push(
      usb
        ? 'На громком ударе вход перегружается: убавьте Gain на звуковой карте.'
        : 'На громком ударе микрофон перегружается: отодвиньте устройство на 20–30 см.'
    );
  }
  if (result.weakStrings.length > 0) {
    advice.push(
      `Не расслышал струны: ${result.weakStrings.join(', ')}. Проверьте строй в тюнере и повторите калибровку ближе к гитаре.`
    );
  }
  if (result.quality === 'poor' && !result.clipping) {
    advice.push(
      usb
        ? 'Сигнал слабый: прибавьте громкость на гитаре или Gain на звуковой карте.'
        : 'Гитара едва громче комнаты: подвиньте устройство ближе и выключите телевизор, вентилятор или музыку.'
    );
  }
  return advice;
}

export const MicCalibrationModal: React.FC<MicCalibrationModalProps> = ({
  frame,
  connected,
  connecting,
  error,
  inputLabel,
  inputProcessed,
  settings,
  onConnect,
  onComplete,
  onClose,
}) => {
  const { guitarType, capoFret, tuningPreset } = settings;
  const strings = useMemo(
    () =>
      getStringsForOffset(
        INSTRUMENT_PRESETS[guitarType].tuningOffset + (capoFret || 0),
        tuningPreset || 'standard'
      )
        .map((s) => ({ stringNumber: s.stringNumber, midi: s.midi, name: s.name }))
        .sort((a, b) => b.stringNumber - a.stringNumber),
    [guitarType, capoFret, tuningPreset]
  );

  const calibrationRef = useRef<MicCalibration | null>(null);
  const completedRef = useRef(false);
  const [state, setState] = useState<CalibrationState | null>(null);

  const begin = () => {
    completedRef.current = false;
    calibrationRef.current = new MicCalibration(strings);
    setState(calibrationRef.current.state);
  };

  // Сменился вход или строй: прежние замеры уже не подходят
  useEffect(() => {
    calibrationRef.current = null;
    setState(null);
  }, [strings, inputLabel, connected]);

  useEffect(() => {
    const calibration = calibrationRef.current;
    if (!calibration || !connected || frame.timestamp === 0 || completedRef.current) return;
    calibration.push(frame);
    const next = calibration.state;
    setState(next);
    if (next.result) {
      completedRef.current = true;
      onComplete(next.result);
    }
  }, [frame, connected, onComplete]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const skip = () => {
    const calibration = calibrationRef.current;
    if (!calibration) return;
    calibration.skip();
    const next = calibration.state;
    setState(next);
    if (next.result && !completedRef.current) {
      completedRef.current = true;
      onComplete(next.result);
    }
  };

  const device = DEVICE[detectDeviceKind()];
  const usb = isUsbInterface(inputLabel);
  const DeviceIcon = device.icon;
  const levelPct = Math.min(100, Math.round(Math.sqrt(frame.rawRms) * 220));
  const phase = state?.phase ?? 'intro';
  const targetName = strings.find((s) => s.stringNumber === state?.target?.stringNumber)?.name;
  const running = phase === 'quiet' || phase === 'strings' || phase === 'strum';
  const result = state?.result ?? null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mic-calibration-title"
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-950/90 backdrop-blur-md p-3 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-lg rounded-3xl border border-slate-700/80 bg-slate-900 p-5 sm:p-6 shadow-2xl shadow-black/70 space-y-5 my-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-sky-500/15 border border-sky-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300">
              <DeviceIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Этот {device.name}
                {inputLabel ? ` • ${inputLabel}` : ''}
              </span>
            </div>
            <h2 id="mic-calibration-title" className="mt-1.5 text-xl font-black text-white">
              Калибровка микрофона
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {phase === 'intro' && (
          <div className="space-y-4 text-sm text-slate-300">
            <p>
              Полминуты: немного тишины, шесть струн по одной и один громкий удар. Настройки
              сохранятся только для этого устройства, на других они свои.
            </p>
            <p className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5">
              {usb
                ? 'Гитара подключена через звуковую карту: выставьте на гитаре обычную для игры громкость.'
                : device.placement}
            </p>
            {isWirelessHeadset(inputLabel) && (
              <p className="flex gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-amber-200">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                Похоже, включён микрофон гарнитуры. Он рассчитан на голос и искажает гитару: выберите
                встроенный микрофон в меню «Вход».
              </p>
            )}
            {connected && inputProcessed && (
              <p className="flex gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-amber-200">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                Система сама обрабатывает звук микрофона. Калибровка поможет, но тихие ноты могут
                пропадать.
              </p>
            )}
            {error && !connected && (
              <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-rose-200">
                {error}
              </p>
            )}
            <button
              onClick={connected ? begin : onConnect}
              disabled={connecting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60 cursor-pointer"
            >
              <Mic className="w-4 h-4" />
              {connected ? 'Начать калибровку' : connecting ? 'Подключаю…' : 'Включить микрофон'}
            </button>
          </div>
        )}

        {running && state && (
          <div className="space-y-4">
            <div className="text-center space-y-1.5" aria-live="polite">
              {phase === 'quiet' && (
                <>
                  <VolumeX className="w-10 h-10 mx-auto text-sky-300" />
                  <p className="text-lg font-bold text-white">Не играйте, слушаю комнату</p>
                  <p className="text-xs text-slate-400">
                    {state.hint === 'too-loud'
                      ? 'Был посторонний звук. Заглушите струны ладонью, замер идёт заново.'
                      : 'Придержите струны ладонью.'}
                  </p>
                </>
              )}
              {phase === 'strings' && state.target && (
                <>
                  <p className="text-4xl font-black text-emerald-300">
                    {state.target.stringNumber}-я струна
                  </p>
                  <p className="text-sm text-slate-300">
                    Дёрните открытую струну {targetName} как обычно и дайте ей прозвучать
                  </p>
                  <p className="min-h-4 text-xs text-amber-300">
                    {state.hint === 'other-string'
                      ? 'Слышу другую ноту. Проверьте номер струны: 6-я самая толстая.'
                      : ''}
                  </p>
                </>
              )}
              {phase === 'strum' && (
                <>
                  <Volume2 className="w-10 h-10 mx-auto text-amber-300" />
                  <p className="text-lg font-bold text-white">Громко ударьте по всем струнам</p>
                  <p className="text-xs text-slate-400">Проверяю, не перегружается ли микрофон</p>
                </>
              )}
            </div>

            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-400"
                style={{ width: `${Math.round(state.progress * 100)}%` }}
              />
            </div>

            <div className="grid grid-cols-6 gap-1.5">
              {strings.map((s) => {
                const done = state.finishedStrings.includes(s.stringNumber);
                const skipped = state.skippedStrings.includes(s.stringNumber);
                const current = state.target?.stringNumber === s.stringNumber;
                return (
                  <div
                    key={s.stringNumber}
                    className={`rounded-xl border py-2 text-center text-xs font-bold ${
                      done
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : skipped
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                          : current
                            ? 'border-sky-400 bg-sky-500/15 text-white'
                            : 'border-slate-800 bg-slate-950 text-slate-500'
                    }`}
                  >
                    {s.stringNumber}
                    <div className="text-[10px] font-medium opacity-80">
                      {done ? '✓' : skipped ? '—' : s.name}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <span>Громкость</span>
              <div className="h-1.5 flex-1 rounded-full bg-slate-800 overflow-hidden">
                <div className="h-full bg-sky-400" style={{ width: `${levelPct}%` }} />
              </div>
            </div>

            {phase !== 'quiet' && (
              <button
                onClick={skip}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
                {phase === 'strum' ? 'Пропустить удар' : 'Не слышит, пропустить струну'}
              </button>
            )}
          </div>
        )}

        {phase === 'failed' && (
          <div className="space-y-4 text-sm text-slate-300">
            <p className="flex gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-amber-200">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              Не услышал ни одной струны, поэтому настройки не изменил. Проверьте, тот ли микрофон
              выбран в меню «Вход», и подвиньте устройство ближе.
            </p>
            <button
              onClick={begin}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Попробовать ещё раз
            </button>
          </div>
        )}

        {phase === 'done' && result && (
          <div className="space-y-4 text-sm text-slate-300">
            <div className="text-center space-y-1">
              <CheckCircle2 className={`w-10 h-10 mx-auto ${QUALITY[result.quality].className}`} />
              <p className={`text-lg font-bold ${QUALITY[result.quality].className}`}>
                {QUALITY[result.quality].title}
              </p>
              <p className="text-xs text-slate-400">
                Гитара громче комнаты на {result.snrDb} дБ • усиление{' '}
                {result.tuning.inputGain.toFixed(1)}x • сохранено для этого устройства
              </p>
            </div>
            {buildAdvice(result, usb).map((text) => (
              <p
                key={text}
                className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-amber-200"
              >
                {text}
              </p>
            ))}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={begin}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 px-4 py-3 font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Повторить
              </button>
              <button
                onClick={onClose}
                className="rounded-xl bg-emerald-500 px-4 py-3 font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
              >
                Готово
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
