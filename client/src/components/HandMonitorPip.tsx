import React, { useEffect, useRef, useState } from 'react';
import {
  CameraOff,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Hand,
} from 'lucide-react';
import type { UserSettings } from '../../../shared/types';
import type { PitchFrame } from '../audio/pitchEngine';
import {
  DetectionThrottle,
  describeCameraError,
  loadVisionModels,
  type VisionModels,
} from '../vision/landmarkers';
import {
  PostureStabilizer,
  analyzeGuitarPosture,
  assignGuitarHands,
  type Landmark3D,
  type PostureAnalysisReport,
} from '../vision/postureAnalyzer';

interface HandMonitorPipProps {
  enabled: boolean;
  frame: PitchFrame;
  micConnected: boolean;
  settings: UserSettings;
  onClose: () => void;
}

const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

/**
 * Compact real-time on-device Hand Monitor strip embedded directly inside Lessons & Chords
 * so the student gets automatic finger-grouping & thumb/arch corrections WHILE playing!
 */
export const HandMonitorPip: React.FC<HandMonitorPipProps> = ({
  enabled,
  frame,
  micConnected,
  settings,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const modelsRef = useRef<VisionModels | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<PostureAnalysisReport | null>(null);

  const frameRef = useRef(frame);
  const micRef = useRef(micConnected);
  const settingsRef = useRef(settings);
  const lastUiRef = useRef(0);

  frameRef.current = frame;
  micRef.current = micConnected;
  settingsRef.current = settings;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const cleanup = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      modelsRef.current?.close();
      modelsRef.current = null;
    };

    const init = async () => {
      setError(null);
      setLoading(true);
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Камера недоступна (нужен HTTPS).');
        }
        const models = await loadVisionModels({ withPose: false });
        modelsRef.current = models;
        const stabilizer = new PostureStabilizer();
        const throttle = new DetectionThrottle();

        if (cancelled) {
          cleanup();
          return;
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 480 }, height: { ideal: 270 }, facingMode: 'user' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          cleanup();
          return;
        }

        streamRef.current = stream;
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          await v.play();
        }
        setLoading(false);

        let lastTime = -1;
        const loop = () => {
          rafRef.current = requestAnimationFrame(loop);
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0) return;
          if (video.currentTime === lastTime || !throttle.ready(performance.now())) return;
          lastTime = video.currentTime;

          if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
          }
          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          const nowMs = performance.now();
          const res = modelsRef.current?.hand.detectForVideo(video, nowMs);
          throttle.done(nowMs, performance.now());
          const hands = (res?.landmarks ?? []) as Landmark3D[][];
          const assigned = assignGuitarHands(
            hands,
            res?.handednesses ?? [],
            settingsRef.current.leftHanded
          );

          const analysis = analyzeGuitarPosture({
            frettingHand: stabilizer.smooth('hand', assigned.frettingHand),
            pickingHand: assigned.pickingHand,
            poseLandmarks: null,
            guitarType: settingsRef.current.guitarType,
            leftHanded: settingsRef.current.leftHanded,
            audioFrame: frameRef.current,
            micConnected: micRef.current,
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
          });

          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.save();
          ctx.translate(canvas.width, 0);
          ctx.scale(-1, 1);

          const warnSet = new Set(analysis.warningLandmarks);
          hands.forEach((lm, hIdx) => {
            const isFret = hIdx === assigned.frettingIdx;
            ctx.lineWidth = isFret ? 2.4 : 1.6;
            ctx.strokeStyle = isFret
              ? analysis.warningLandmarks.length > 0
                ? '#fbbf24'
                : '#34d399'
              : '#38bdf8';
            for (const [a, b] of HAND_CONNECTIONS) {
              ctx.beginPath();
              ctx.moveTo(lm[a].x * canvas.width, lm[a].y * canvas.height);
              ctx.lineTo(lm[b].x * canvas.width, lm[b].y * canvas.height);
              ctx.stroke();
            }
            lm.forEach((pt, idx) => {
              const isW = isFret && warnSet.has(idx);
              ctx.fillStyle = isW ? '#f43f5e' : isFret ? '#34d399' : '#7dd3fc';
              ctx.beginPath();
              ctx.arc(pt.x * canvas.width, pt.y * canvas.height, isW ? 4.5 : 2.6, 0, Math.PI * 2);
              ctx.fill();
            });
          });
          ctx.restore();

          if (nowMs - lastUiRef.current > 200) {
            lastUiRef.current = nowMs;
            setReport(stabilizer.stabilize(analysis, nowMs));
          }
        };
        loop();
      } catch (err) {
        if (!cancelled) {
          cleanup();
          setLoading(false);
          setReport(null);
          setError(describeCameraError(err));
        }
      }
    };

    void init();
    return () => {
      cancelled = true;
      cleanup();
      setLoading(false);
      setReport(null);
    };
  }, [enabled]);

  if (!enabled) return null;

  const urgentCheck =
    report?.checks.find((c) => c.status === 'fix') ??
    report?.checks.find((c) => c.status === 'warn');
  const allGood =
    report && report.frettingHandDetected && !urgentCheck;

  return (
    <div
      className={`rounded-2xl border p-3 flex flex-wrap sm:flex-nowrap items-center gap-3.5 transition ${
        error
          ? 'border-rose-500/40 bg-rose-500/10'
          : urgentCheck?.status === 'fix'
            ? 'border-amber-400/50 bg-amber-500/10'
            : allGood
              ? 'border-emerald-500/40 bg-emerald-500/10'
              : 'border-slate-800 bg-slate-900/85'
      }`}
    >
      {/* Compact Mirrored Live Hand Camera */}
      <div className="relative w-36 h-22 rounded-xl overflow-hidden bg-slate-950 border border-slate-800 shrink-0 flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          className="w-full h-full object-cover -scale-x-100"
        />
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        />
        {loading && (
          <div className="absolute inset-0 bg-slate-950/80 flex items-center justify-center">
            <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" />
          </div>
        )}
      </div>

      {/* Live Automatic Hand Feedback */}
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-black text-white">
            {error ? (
              <AlertTriangle className="w-4 h-4 text-rose-400" />
            ) : allGood ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <Hand className="w-4 h-4 text-sky-400" />
            )}
            <span>
              {error
                ? 'Ошибка камеры'
                : loading
                  ? 'Запускаю автоконтроль рук на устройстве...'
                  : !report?.frettingHandDetected
                    ? `Автоконтроль рук: покажите ${settings.leftHanded ? 'правую' : 'левую'} руку на грифе`
                    : allGood
                      ? `Руки стоят правильно! (${report.overallScore}%)`
                      : urgentCheck
                        ? `Поправьте: ${urgentCheck.label}`
                        : 'Анализ рук...'}
            </span>
          </div>

          <button
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer shrink-0"
          >
            <CameraOff className="w-3 h-3" />
            Выкл
          </button>
        </div>

        <p className="text-xs text-slate-300 leading-snug">
          {error
            ? error
            : report?.combinedMicTip
              ? report.combinedMicTip
              : urgentCheck
                ? urgentCheck.advice
                : allGood
                  ? 'Пальцы сгруппированы «молоточками», большой палец на месте — можно смело играть!'
                  : 'Держите гриф в поле зрения камеры: я автоматически подскажу, если пальцы лягут плоско или запястье зажмётся.'}
        </p>
      </div>
    </div>
  );
};
