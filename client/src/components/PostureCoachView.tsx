import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Sparkles,
  Loader2,
  FlipHorizontal2,
  Volume2,
  VolumeX,
  ShieldCheck,
  Mic,
  Cpu,
} from 'lucide-react';
import type { AiAnalysisResponse, UserSettings } from '../../../shared/types';
import type { PitchFrame } from '../audio/pitchEngine';
import { INSTRUMENT_PRESETS } from '../audio/instrumentPresets';
import {
  analyzeGuitarPosture,
  assignGuitarHands,
  type Landmark3D,
  type PostureAnalysisReport,
} from '../vision/postureAnalyzer';
import { api } from '../api/client';

interface PostureCoachViewProps {
  frame: PitchFrame;
  connected: boolean;
  settings: UserSettings;
  onConnectMic: () => void;
}

// MediaPipe 21-point Hand bone connections
const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // index
  [5, 9], [9, 10], [10, 11], [11, 12],  // middle
  [9, 13], [13, 14], [14, 15], [15, 16],// ring
  [13, 17], [17, 18], [18, 19], [19, 20],// pinky
  [0, 17],
];

// MediaPipe upper-body pose bones (shoulders & arms)
const POSE_UPPER_CONNECTIONS: [number, number][] = [
  [11, 12], // shoulders
  [11, 13], [13, 15], // left arm
  [12, 14], [14, 16], // right arm
];

const CDN_WASM_ROOT =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm';
const CDN_HAND_MODEL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const CDN_POSE_MODEL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

async function assetExists(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

export const PostureCoachView: React.FC<PostureCoachViewProps> = ({
  frame,
  connected,
  settings,
  onConnectMic,
}) => {
  const preset = INSTRUMENT_PRESETS[settings.guitarType];

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  // Loaded on-device MediaPipe instances
  const handLandmarkerRef = useRef<{
    detectForVideo: (
      video: HTMLVideoElement,
      timestampMs: number
    ) => {
      landmarks?: Landmark3D[][];
      handednesses?: { categoryName: string; score: number }[][];
    };
    close?: () => void;
  } | null>(null);
  const poseLandmarkerRef = useRef<{
    detectForVideo: (
      video: HTMLVideoElement,
      timestampMs: number
    ) => { landmarks?: Landmark3D[][] };
    close?: () => void;
  } | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [loadingStage, setLoadingStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [mirrored, setMirrored] = useState(true);
  const [voiceHints, setVoiceHints] = useState(false);
  const [cameras, setCameras] = useState<{ deviceId: string; label: string }[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [runtimeMode, setRuntimeMode] = useState<'local' | 'cdn' | null>(null);

  const [report, setReport] = useState<PostureAnalysisReport | null>(null);
  const [smoothedScore, setSmoothedScore] = useState(0);

  // Optional AI Vision Snapshot Coach
  const [aiReport, setAiReport] = useState<AiAnalysisResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Live refs for the 30fps loop
  const frameRef = useRef(frame);
  const connectedRef = useRef(connected);
  const settingsRef = useRef(settings);
  const mirroredRef = useRef(mirrored);
  const voiceHintsRef = useRef(voiceHints);
  const lastUiUpdateRef = useRef(0);
  const lastVoiceMsRef = useRef(0);
  const emaScoreRef = useRef(0);

  frameRef.current = frame;
  connectedRef.current = connected;
  settingsRef.current = settings;
  mirroredRef.current = mirrored;
  voiceHintsRef.current = voiceHints;

  const stopCamera = useCallback(() => {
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
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      handLandmarkerRef.current?.close?.();
      poseLandmarkerRef.current?.close?.();
      handLandmarkerRef.current = null;
      poseLandmarkerRef.current = null;
    };
  }, [stopCamera]);

  const ensureModelsLoaded = useCallback(async () => {
    if (handLandmarkerRef.current && poseLandmarkerRef.current) return;

    setLoadingModels(true);
    setLoadingStage('Загрузка локального ИИ-движка (WebAssembly)...');

    const mp = await import('@mediapipe/tasks-vision');

    // Prefer locally bundled models inside our Docker image (works offline in LAN!)
    const hasLocalWasm = await assetExists('/mediapipe/wasm/vision_wasm_internal.wasm');
    const hasLocalHand = await assetExists('/mediapipe/models/hand_landmarker.task');
    const hasLocalPose = await assetExists('/mediapipe/models/pose_landmarker_lite.task');

    const wasmRoot = hasLocalWasm ? '/mediapipe/wasm' : CDN_WASM_ROOT;
    const handModelPath = hasLocalHand
      ? '/mediapipe/models/hand_landmarker.task'
      : CDN_HAND_MODEL;
    const poseModelPath = hasLocalPose
      ? '/mediapipe/models/pose_landmarker_lite.task'
      : CDN_POSE_MODEL;

    setRuntimeMode(hasLocalWasm && hasLocalHand ? 'local' : 'cdn');

    const vision = await mp.FilesetResolver.forVisionTasks(wasmRoot);

    setLoadingStage('Инициализация модели кистей (21 точка × 2 руки)...');
    const createHand = async (delegate: 'GPU' | 'CPU') =>
      mp.HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: handModelPath, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.45,
        minHandPresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });

    try {
      handLandmarkerRef.current = await createHand('GPU');
    } catch {
      handLandmarkerRef.current = await createHand('CPU');
    }

    setLoadingStage('Инициализация модели осанки и плеч...');
    const createPose = async (delegate: 'GPU' | 'CPU') =>
      mp.PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: poseModelPath, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.45,
        minPosePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });

    try {
      poseLandmarkerRef.current = await createPose('GPU');
    } catch {
      poseLandmarkerRef.current = await createPose('CPU');
    }

    setLoadingStage('');
    setLoadingModels(false);
  }, []);

  const startCamera = useCallback(
    async (deviceId?: string) => {
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(
          window.isSecureContext
            ? 'Браузер не поддерживает доступ к камере.'
            : 'Доступ к камере требует HTTPS. Откройте приложение по https://.'
        );
        return;
      }

      try {
        await ensureModelsLoaded();

        stopCamera();
        const targetCam = deviceId ?? selectedCameraId;
        const stream = await navigator.mediaDevices.getUserMedia({
          video: targetCam
            ? {
                deviceId: { ideal: targetCam },
                width: { ideal: 960 },
                height: { ideal: 540 },
                facingMode: 'user',
              }
            : {
                width: { ideal: 960 },
                height: { ideal: 540 },
                facingMode: 'user',
              },
          audio: false,
        });

        streamRef.current = stream;

        // Enumerate cameras once permission is granted
        const allDevs = await navigator.mediaDevices.enumerateDevices();
        setCameras(
          allDevs
            .filter((d) => d.kind === 'videoinput')
            .map((d, i) => ({
              deviceId: d.deviceId,
              label: d.label || `Камера #${i + 1}`,
            }))
        );

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setCameraActive(true);

        let lastVideoTime = -1;

        const renderLoop = () => {
          rafRef.current = requestAnimationFrame(renderLoop);
          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (!v || !canvas || v.readyState < 2 || v.videoWidth === 0) return;

          if (v.currentTime === lastVideoTime) return;
          lastVideoTime = v.currentTime;

          if (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
          }

          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          const nowMs = performance.now();
          const handRes = handLandmarkerRef.current?.detectForVideo(v, nowMs);
          const poseRes = poseLandmarkerRef.current?.detectForVideo(v, nowMs);

          const hands = (handRes?.landmarks ?? []) as Landmark3D[][];
          const handednesses = handRes?.handednesses ?? [];
          const pose = (poseRes?.landmarks?.[0] ?? null) as Landmark3D[] | null;

          const assigned = assignGuitarHands(
            hands,
            handednesses,
            settingsRef.current.leftHanded
          );

          const analysis = analyzeGuitarPosture({
            frettingHand: assigned.frettingHand,
            pickingHand: assigned.pickingHand,
            poseLandmarks: pose,
            guitarType: settingsRef.current.guitarType,
            leftHanded: settingsRef.current.leftHanded,
            audioFrame: frameRef.current,
            micConnected: connectedRef.current,
          });

          // Draw live biomechanical overlay on canvas
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.save();
          if (mirroredRef.current) {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
          }

          // Subtle guitar-neck angle guide line
          const isStrict =
            settingsRef.current.guitarType === 'classical' ||
            settingsRef.current.guitarType === 'guitalele';
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.2)';
          ctx.setLineDash([8, 8]);
          ctx.lineWidth = 2;
          ctx.beginPath();
          const cx = canvas.width * 0.5;
          const cy = canvas.height * 0.68;
          const tiltRad = ((isStrict ? 26 : 16) * Math.PI) / 180;
          const dir = settingsRef.current.leftHanded ? -1 : 1;
          ctx.moveTo(cx - dir * 160, cy + Math.sin(tiltRad) * 160);
          ctx.lineTo(cx + dir * 210, cy - Math.sin(tiltRad) * 210);
          ctx.stroke();
          ctx.setLineDash([]);

          // Draw upper-body shoulders & elbows
          if (pose) {
            const shoulderCheck = analysis.checks.find((c) => c.id === 'shoulders');
            const shoulderColor =
              shoulderCheck?.status === 'fix'
                ? '#fb7185'
                : shoulderCheck?.status === 'warn'
                  ? '#fbbf24'
                  : '#38bdf8';

            ctx.lineWidth = 3;
            ctx.strokeStyle = shoulderColor;
            for (const [a, b] of POSE_UPPER_CONNECTIONS) {
              const pa = pose[a];
              const pb = pose[b];
              if (!pa || !pb) continue;
              ctx.beginPath();
              ctx.moveTo(pa.x * canvas.width, pa.y * canvas.height);
              ctx.lineTo(pb.x * canvas.width, pb.y * canvas.height);
              ctx.stroke();
            }
            for (const idx of [11, 12, 13, 14]) {
              const pt = pose[idx];
              if (!pt) continue;
              ctx.fillStyle = idx === 11 || idx === 12 ? shoulderColor : '#94a3b8';
              ctx.beginPath();
              ctx.arc(pt.x * canvas.width, pt.y * canvas.height, 5.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Draw Hand Skeletons (highlight warning joints in rose/amber!)
          const warnSet = new Set(analysis.warningLandmarks);
          hands.forEach((lm, handIdx) => {
            const isFretting = handIdx === assigned.frettingIdx;
            ctx.lineWidth = isFretting ? 3.2 : 2.2;
            ctx.strokeStyle = isFretting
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

            lm.forEach((pt, ptIdx) => {
              const isWarn = isFretting && warnSet.has(ptIdx);
              ctx.fillStyle = isWarn
                ? '#f43f5e'
                : isFretting
                  ? '#34d399'
                  : '#7dd3fc';
              ctx.beginPath();
              ctx.arc(
                pt.x * canvas.width,
                pt.y * canvas.height,
                isWarn ? 6.5 : 4,
                0,
                Math.PI * 2
              );
              ctx.fill();
              if (isWarn) {
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.stroke();
              }
            });
          });

          ctx.restore();

          // Throttle React UI state updates to ~10 Hz for silky-smooth rendering
          if (nowMs - lastUiUpdateRef.current > 110) {
            lastUiUpdateRef.current = nowMs;
            if (analysis.overallScore > 0) {
              emaScoreRef.current =
                emaScoreRef.current === 0
                  ? analysis.overallScore
                  : emaScoreRef.current * 0.72 + analysis.overallScore * 0.28;
            } else {
              emaScoreRef.current = 0;
            }
            setSmoothedScore(Math.round(emaScoreRef.current));
            setReport(analysis);

            // Optional gentle voice hint (at most once every 7 seconds)
            if (
              voiceHintsRef.current &&
              typeof window !== 'undefined' &&
              'speechSynthesis' in window &&
              nowMs - lastVoiceMsRef.current > 7000
            ) {
              const urgent = analysis.checks.find((c) => c.status === 'fix');
              if (urgent) {
                lastVoiceMsRef.current = nowMs;
                window.speechSynthesis.cancel();
                const u = new SpeechSynthesisUtterance(urgent.advice);
                u.lang = 'ru-RU';
                u.rate = 1.05;
                window.speechSynthesis.speak(u);
              }
            }
          }
        };

        renderLoop();
      } catch (err) {
        setLoadingModels(false);
        setLoadingStage('');
        setCameraActive(false);
        setError(
          err instanceof Error
            ? err.message
            : 'Не удалось включить камеру или загрузить локальную модель распознавания рук.'
        );
      }
    },
    [ensureModelsLoaded, selectedCameraId, stopCamera]
  );

  // Capture current frame as JPEG and ask user's Vision LLM for a detailed human-style teacher review
  const handleAiSnapshotReview = async () => {
    const video = videoRef.current;
    if (!video || !cameraActive) return;
    setAiLoading(true);
    setAiError(null);

    try {
      const snapCanvas = document.createElement('canvas');
      const targetW = Math.min(720, video.videoWidth || 640);
      const targetH = Math.round(
        targetW * ((video.videoHeight || 480) / Math.max(1, video.videoWidth || 640))
      );
      snapCanvas.width = targetW;
      snapCanvas.height = targetH;
      const sctx = snapCanvas.getContext('2d');
      if (sctx) {
        if (mirrored) {
          sctx.translate(targetW, 0);
          sctx.scale(-1, 1);
        }
        sctx.drawImage(video, 0, 0, targetW, targetH);
      }
      const imageDataUrl = snapCanvas.toDataURL('image/jpeg', 0.8);
      const summary = report
        ? report.checks.map((c) => `${c.label}: ${c.valueText}`).join('; ')
        : 'Руки в кадре';

      const res = await api.analyzePostureSnapshot({
        imageDataUrl,
        metricsSummary: summary,
      });
      setAiReport(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Ошибка разбора фото с ИИ');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Camera Controls */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 mb-1">
            <Cpu className="w-3.5 h-3.5" />
            100% на вашем устройстве (WebAssembly / WebGL) • {preset.shortLabel}
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white">
            Умное зеркало: анализ постановки рук и осанки
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Нейросеть работает прямо в вашем браузере (видео никуда не отправляется): проверяет округление пальцев, группировку кисти, большой палец, запястье и плечи!
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!cameraActive ? (
            <button
              onClick={() => void startCamera()}
              disabled={loadingModels}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-emerald-400 shadow-lg shadow-emerald-500/25 cursor-pointer disabled:opacity-60"
            >
              {loadingModels ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Camera className="w-4 h-4" />
              )}
              {loadingModels ? 'Загрузка модели...' : 'Включить камеру-тренер'}
            </button>
          ) : (
            <button
              onClick={stopCamera}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-500/20 border border-rose-500/40 px-4 py-2.5 text-sm font-bold text-rose-200 hover:bg-rose-500/30 cursor-pointer"
            >
              <CameraOff className="w-4 h-4" />
              Выключить камеру
            </button>
          )}

          <button
            onClick={() => setMirrored((m) => !m)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
              mirrored
                ? 'border-sky-500/45 bg-sky-500/15 text-sky-200'
                : 'border-slate-800 bg-slate-950 text-slate-400'
            }`}
            title="Зеркальное отображение видео"
          >
            <FlipHorizontal2 className="w-4 h-4" />
            Зеркало
          </button>

          <button
            onClick={() => setVoiceHints((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
              voiceHints
                ? 'border-purple-500/45 bg-purple-500/15 text-purple-200'
                : 'border-slate-800 bg-slate-950 text-slate-400'
            }`}
            title="Озвучивать важные правки голосом, чтобы не отрывать взгляд от гитары"
          >
            {voiceHints ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            Голос
          </button>

          {cameras.length > 1 && (
            <select
              value={selectedCameraId}
              onChange={(e) => {
                setSelectedCameraId(e.target.value);
                if (cameraActive) void startCamera(e.target.value);
              }}
              className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 max-w-[170px] truncate"
            >
              {cameras.map((c) => (
                <option key={c.deviceId} value={c.deviceId}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Split: Smart Mirror Video (left) + Live Biomechanics Coach Panel (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Camera + Canvas Skeleton Overlay */}
        <div className="lg:col-span-7 space-y-3">
          <div className="relative overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 aspect-video flex items-center justify-center shadow-2xl">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${mirrored ? '-scale-x-100' : ''} ${
                cameraActive ? 'opacity-100' : 'opacity-0'
              }`}
            />
            <canvas
              ref={canvasRef}
              className="absolute inset-0 w-full h-full pointer-events-none"
            />

            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center space-y-3">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                  {loadingModels ? (
                    <Loader2 className="w-8 h-8 animate-spin" />
                  ) : (
                    <Camera className="w-8 h-8" />
                  )}
                </div>
                <div className="text-base font-bold text-white">
                  {loadingModels
                    ? loadingStage || 'Загружаю нейросеть на ваше устройство...'
                    : 'Включите камеру, чтобы проверить руки и посадку'}
                </div>
                <p className="text-xs text-slate-400 max-w-md">
                  Сядьте примерно в метре от экрана, чтобы в кадре были плечи, гитара и обе кисти. Все вычисления идут локально прямо на вашем устройстве.
                </p>
              </div>
            )}

            {/* Live Overlay Privacy & Engine Badge */}
            {cameraActive && (
              <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-950/80 border border-emerald-500/35 px-2.5 py-1 text-[10px] font-bold text-emerald-300 backdrop-blur">
                  <ShieldCheck className="w-3 h-3" />
                  Локально на устройстве ({runtimeMode === 'local' ? 'офлайн NAS' : 'WASM'})
                </span>
                {report && (
                  <span className="rounded-full bg-slate-950/80 border border-slate-700 px-2.5 py-1 text-[10px] font-semibold text-slate-200 backdrop-blur">
                    Кистей в кадре: {report.handsVisible}
                  </span>
                )}
              </div>
            )}

            {/* Live Priority Advice Ribbon at Bottom of Mirror */}
            {cameraActive && report && (
              <div className="absolute bottom-3 inset-x-3 rounded-2xl border border-slate-700/80 bg-slate-950/85 backdrop-blur-md px-4 py-2.5">
                <div className="text-xs sm:text-sm font-black text-white">
                  {report.headline}
                </div>
                <div className="text-[11px] text-slate-300 mt-0.5">
                  {report.primaryAction}
                </div>
              </div>
            )}
          </div>

          {/* Combined Camera + Microphone Synergy Strip */}
          {report?.combinedMicTip ? (
            <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/12 px-4 py-3 text-xs text-emerald-100 flex items-center gap-2.5">
              <Mic className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{report.combinedMicTip}</span>
            </div>
          ) : (
            !connected && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Подключите ещё и <strong>микрофон</strong> — тогда тренажёр свяжет картинку рук с чистотой звука и подскажет причину дребезга!
                </span>
                <button
                  onClick={onConnectMic}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 font-bold text-emerald-300 hover:bg-emerald-500/30 cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  Включить микрофон
                </button>
              </div>
            )
          )}

          {/* Optional Deep Snapshot Review via User's Vision LLM */}
          {cameraActive && (
            <div className="rounded-2xl border border-purple-500/30 bg-purple-950/20 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-purple-100">
                  <strong className="text-purple-300">Глубокий разбор фото с ИИ-учителем:</strong>{' '}
                  сделает один стоп-кадр и разберёт общую посадку (требует Vision-модель в Настройках).
                </div>
                <button
                  onClick={() => void handleAiSnapshotReview()}
                  disabled={aiLoading}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-purple-500 px-3.5 py-2 text-xs font-black text-slate-950 hover:bg-purple-400 cursor-pointer disabled:opacity-60 shrink-0"
                >
                  {aiLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {aiLoading ? 'Анализирую фото...' : 'Оценить кадр с ИИ'}
                </button>
              </div>

              {aiError && <p className="text-xs text-rose-300">{aiError}</p>}

              {aiReport && (
                <div className="rounded-xl border border-purple-500/25 bg-slate-950/80 p-3.5 text-xs space-y-2">
                  <p className="text-slate-100 leading-relaxed">{aiReport.summary}</p>
                  {aiReport.focusAreas.length > 0 && (
                    <div className="text-amber-200">
                      <strong>Что поправить:</strong> {aiReport.focusAreas.join(' • ')}
                    </div>
                  )}
                  {aiReport.nextSteps.length > 0 && (
                    <div className="text-emerald-200">
                      <strong>Как сгруппировать:</strong> {aiReport.nextSteps.join(' • ')}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Live Score + 5 Biomechanical Indicators */}
        <div className="lg:col-span-5 rounded-3xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
          {/* Big Circular Score */}
          <div className="flex items-center gap-4 pb-3 border-b border-slate-800">
            <svg viewBox="0 0 68 68" className="w-16 h-16 shrink-0">
              <circle cx="34" cy="34" r="27" fill="none" stroke="#1e293b" strokeWidth="7" />
              <circle
                cx="34"
                cy="34"
                r="27"
                fill="none"
                stroke={
                  smoothedScore >= 85
                    ? '#34d399'
                    : smoothedScore >= 65
                      ? '#fbbf24'
                      : '#fb7185'
                }
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 27}
                strokeDashoffset={2 * Math.PI * 27 * (1 - smoothedScore / 100)}
                transform="rotate(-90 34 34)"
              />
              <text x="34" y="39" textAnchor="middle" fill="#ffffff" fontSize="14" fontWeight="900">
                {smoothedScore}%
              </text>
            </svg>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Оценка постановки ({preset.shortLabel})
              </div>
              <div className="text-base font-black text-white mt-0.5">
                {!cameraActive
                  ? 'Ожидание камеры'
                  : smoothedScore >= 85
                    ? 'Отличная техника! ✓'
                    : smoothedScore >= 65
                      ? 'Хорошо — есть мелкие правки'
                      : smoothedScore > 0
                        ? 'Нужно сгруппировать руки'
                        : 'Покажите руки в кадр'}
              </div>
            </div>
          </div>

          {/* 5 Real-Time Check Cards */}
          <div className="space-y-2.5">
            {(
              report?.checks ?? [
                {
                  id: 'curl',
                  label: 'Округление пальцев («молоточки»)',
                  status: 'missing' as const,
                  score: 0,
                  valueText: '—',
                  advice: 'Пальцы должны стоять дугой на кончиках подушечек.',
                },
                {
                  id: 'grouping',
                  label: 'Группировка кисти (мизинец)',
                  status: 'missing' as const,
                  score: 0,
                  valueText: '—',
                  advice: 'Свободные пальцы держите собранно над ладами.',
                },
                {
                  id: 'thumb',
                  label: 'Большой палец за грифом',
                  status: 'missing' as const,
                  score: 0,
                  valueText: '—',
                  advice:
                    settings.guitarType === 'classical' || settings.guitarType === 'guitalele'
                      ? 'В классике и гиталеле большой палец строго сзади грифа.'
                      : 'Удобная опора без зажатия ладони.',
                },
                {
                  id: 'wrist',
                  label: 'Положение запястья',
                  status: 'missing' as const,
                  score: 0,
                  valueText: '—',
                  advice: 'Избегайте сильного излома кисти — приподнимите гриф.',
                },
                {
                  id: 'shoulders',
                  label: 'Плечи и осанка',
                  status: 'missing' as const,
                  score: 0,
                  valueText: '—',
                  advice: 'Плечи на одном уровне, без зажатости.',
                },
              ]
            ).map((chk) => (
              <div
                key={chk.id}
                className={`rounded-2xl border p-3 transition ${
                  chk.status === 'good'
                    ? 'border-emerald-500/35 bg-emerald-500/10'
                    : chk.status === 'warn'
                      ? 'border-amber-500/40 bg-amber-500/10'
                      : chk.status === 'fix'
                        ? 'border-rose-500/45 bg-rose-500/12'
                        : 'border-slate-800 bg-slate-950/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    {chk.status === 'good' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : chk.status === 'warn' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : chk.status === 'fix' ? (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    ) : (
                      <span className="h-3 w-3 rounded-full bg-slate-700 shrink-0" />
                    )}
                    <span>{chk.label}</span>
                  </div>
                  <span className="text-[11px] font-mono font-bold text-slate-300 shrink-0">
                    {chk.valueText}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-300 leading-relaxed pl-6">
                  {chk.advice}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
