import type { HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';

/**
 * Версия закреплена и должна совпадать с package.json: чужой wasm с этим JS не работает.
 * В 1.4.0 и 1.5.0 распознавание падает на первом же кадре («table index is out of bounds»),
 * а 1.3.0 отправляет статистику использования в Google (odml.pa.googleapis.com).
 * Перед обновлением проверьте и камеру в браузере, и сетевые запросы.
 */
const TASKS_VISION_VERSION = '0.10.35';
const LOCAL_WASM_ROOT = '/mediapipe/wasm';
const CDN_WASM_ROOT = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;

const MODELS = {
  hand: {
    local: '/mediapipe/models/hand_landmarker.task',
    cdn: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  },
  pose: {
    local: '/mediapipe/models/pose_landmarker_lite.task',
    cdn: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  },
};

/** Файл действительно лежит на сервере, а не подменён страницей приложения */
async function assetExists(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok && !(res.headers.get('content-type') ?? '').includes('text/html');
  } catch {
    return false;
  }
}

export interface VisionModels {
  hand: HandLandmarker;
  pose: PoseLandmarker | null;
  runtimeMode: 'local' | 'cdn';
  close: () => void;
}

/** Общая загрузка нейросетей кистей и осанки для «Умного зеркала» и мини-камеры в уроках. */
export async function loadVisionModels(opts: {
  withPose: boolean;
  onStage?: (stage: string) => void;
}): Promise<VisionModels> {
  opts.onStage?.('Загрузка локального ИИ-движка (WebAssembly)...');
  const [mp, localWasm, localHand, localPose] = await Promise.all([
    import('@mediapipe/tasks-vision'),
    assetExists(`${LOCAL_WASM_ROOT}/vision_wasm_internal.wasm`),
    assetExists(MODELS.hand.local),
    opts.withPose ? assetExists(MODELS.pose.local) : Promise.resolve(true),
  ]);
  const vision = await mp.FilesetResolver.forVisionTasks(localWasm ? LOCAL_WASM_ROOT : CDN_WASM_ROOT);

  const withGpuFallback = async <T>(create: (delegate: 'GPU' | 'CPU') => Promise<T>): Promise<T> => {
    try {
      return await create('GPU');
    } catch {
      return create('CPU');
    }
  };

  opts.onStage?.('Инициализация модели кистей (21 точка × 2 руки)...');
  const hand = await withGpuFallback((delegate) =>
    mp.HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: localHand ? MODELS.hand.local : MODELS.hand.cdn, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.45,
      minHandPresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    })
  );

  let pose: PoseLandmarker | null = null;
  if (opts.withPose) {
    opts.onStage?.('Инициализация модели осанки и плеч...');
    try {
      pose = await withGpuFallback((delegate) =>
        mp.PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: localPose ? MODELS.pose.local : MODELS.pose.cdn, delegate },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        })
      );
    } catch (err) {
      hand.close();
      throw err;
    }
  }

  return {
    hand,
    pose,
    runtimeMode: localWasm && localHand && localPose ? 'local' : 'cdn',
    close: () => {
      hand.close();
      pose?.close();
    },
  };
}

/**
 * Нейросеть считает в том же потоке, что и слух тренажёра. Даём ей не больше ~15 кадров в секунду
 * и не больше половины времени, чтобы на слабом устройстве не замирали ноты и метроном.
 */
export class DetectionThrottle {
  private nextAt = 0;

  ready(now: number): boolean {
    return now >= this.nextAt;
  }

  done(startedAt: number, finishedAt: number): void {
    this.nextAt = Math.max(startedAt + 66, finishedAt + (finishedAt - startedAt));
  }
}

/** Понятная причина, почему камера не включилась */
export function describeCameraError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Доступ к камере запрещён. Разрешите камеру через значок замка в адресной строке и попробуйте снова.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Камера не найдена.';
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'Камера занята другой программой. Закройте её и попробуйте снова.';
  }
  return err instanceof Error && err.message
    ? `Не удалось запустить распознавание рук: ${err.message}`
    : 'Не удалось запустить камеру или нейросеть распознавания рук.';
}
