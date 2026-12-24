import type { GuitarType } from '../../../shared/types';
import type { PitchFrame } from '../audio/pitchEngine';

export interface Landmark3D {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export type CheckStatus = 'good' | 'warn' | 'fix' | 'missing';

export interface PostureCheckItem {
  id: 'curl' | 'grouping' | 'thumb' | 'wrist' | 'shoulders';
  label: string;
  status: CheckStatus;
  score: number; // 0..100
  valueText: string;
  advice: string;
}

/**
 * MediaPipe отдаёт x в долях ширины, а y в долях высоты кадра. На 16:9 это сжимает
 * картинку по горизонтали и искажает все углы, поэтому приводим y к масштабу x.
 */
export function correctAspect(points: Landmark3D[], videoWidth: number, videoHeight: number): Landmark3D[] {
  const k = videoHeight / Math.max(1, videoWidth);
  return points.map((p) => ({ ...p, y: p.y * k }));
}

/** Модель осанки возвращает все 33 точки всегда, даже догадки за краем кадра */
function isReliable(p: Landmark3D | undefined, yMax: number): p is Landmark3D {
  if (!p) return false;
  return (p.visibility ?? 1) >= 0.5 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= yMax;
}

export interface PostureAnalysisReport {
  overallScore: number; // 0..100
  handsVisible: number;
  frettingHandDetected: boolean;
  pickingHandDetected: boolean;
  poseDetected: boolean;
  headline: string;
  primaryAction: string;
  combinedMicTip: string | null;
  checks: PostureCheckItem[];
  /** Indices of fretting hand landmarks to highlight in amber/rose on canvas */
  warningLandmarks: number[];
}

function dist2D(a: Landmark3D, b: Landmark3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Angle ABC in degrees (0..180) at vertex B
 */
function angleDeg(a: Landmark3D, b: Landmark3D, c: Landmark3D): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v1z = (a.z - b.z) * 0.65;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const v2z = (c.z - b.z) * 0.65;
  const dot = v1x * v2x + v1y * v2y + v1z * v2z;
  const m1 = Math.hypot(v1x, v1y, v1z);
  const m2 = Math.hypot(v2x, v2y, v2z);
  if (m1 < 1e-5 || m2 < 1e-5) return 180;
  const cos = Math.max(-1, Math.min(1, dot / (m1 * m2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Picks which detected MediaPipe hand is the Fretting Hand (on the guitar neck)
 * and which is the Picking/Strumming Hand (over the body).
 *
 * Uses MediaPipe handedness labels when available, with spatial X-coordinate fallback
 * (for right-handed guitarists sitting facing a camera, the fretting left hand is on the
 * right side of the raw unmirrored camera image, i.e., larger x; reversed for left-handed!).
 */
export function assignGuitarHands(
  hands: Landmark3D[][],
  handednesses: { categoryName: string; score: number }[][],
  leftHanded: boolean
): {
  frettingHand: Landmark3D[] | null;
  pickingHand: Landmark3D[] | null;
  frettingIdx: number;
  pickingIdx: number;
} {
  if (hands.length === 0) {
    return { frettingHand: null, pickingHand: null, frettingIdx: -1, pickingIdx: -1 };
  }

  // Две руки надёжнее различать по взаимному положению, одну — по метке модели.
  if (hands.length >= 2) {
    const x0 = hands[0][0].x;
    const x1 = hands[1][0].x;
    // In raw front camera image (before CSS mirror): person's LEFT hand is at HIGHER x (right side of raw frame).
    // For a right-handed guitarist: fretting hand = person's LEFT hand (higher x).
    // For a left-handed guitarist: fretting hand = person's RIGHT hand (lower x).
    const firstIsFretting = leftHanded ? x0 < x1 : x0 > x1;
    const fIdx = firstIsFretting ? 0 : 1;
    const pIdx = firstIsFretting ? 1 : 0;
    return {
      frettingHand: hands[fIdx],
      pickingHand: hands[pIdx],
      frettingIdx: fIdx,
      pickingIdx: pIdx,
    };
  }

  // Видна одна рука: верим модели, какая это рука, а при сомнении смотрим на положение в кадре
  const h = hands[0];
  const label = handednesses[0]?.[0];
  const frettingLabel = leftHanded ? 'Right' : 'Left';
  const looksLikeFretting =
    label && label.score >= 0.8
      ? label.categoryName === frettingLabel
      : leftHanded
        ? h[0].x < 0.5
        : h[0].x > 0.5;

  if (looksLikeFretting) {
    return { frettingHand: h, pickingHand: null, frettingIdx: 0, pickingIdx: -1 };
  }
  return { frettingHand: null, pickingHand: h, frettingIdx: -1, pickingIdx: 0 };
}

/**
 * Evaluates real-time guitar biomechanics from on-device MediaPipe Hand + Pose landmarks
 * and fuses them with live microphone pitch/buzz telemetry!
 */
export function analyzeGuitarPosture(params: {
  frettingHand: Landmark3D[] | null;
  pickingHand: Landmark3D[] | null;
  poseLandmarks: Landmark3D[] | null;
  guitarType: GuitarType;
  leftHanded: boolean;
  audioFrame: Pick<PitchFrame, 'active' | 'buzzing' | 'noteName'>;
  micConnected: boolean;
  videoWidth: number;
  videoHeight: number;
}): PostureAnalysisReport {
  const { pickingHand, videoWidth, videoHeight } = params;
  const toSquare = (pts: Landmark3D[] | null) =>
    pts && correctAspect(pts, videoWidth, videoHeight);
  const frettingHand = toSquare(params.frettingHand);
  const poseLandmarks = toSquare(params.poseLandmarks);
  const yMax = videoHeight / Math.max(1, videoWidth);
  const {
    guitarType,
    leftHanded,
    audioFrame,
    micConnected,
  } = params;

  const frettingSide = leftHanded ? 'правую' : 'левую';
  const isStrictClassical = guitarType === 'classical' || guitarType === 'guitalele';
  const checks: PostureCheckItem[] = [];
  const warningLandmarks: number[] = [];

  // 1) Finger Arch / Curl ("Hammer fingers" — prevents muting adjacent strings)
  if (frettingHand) {
    const pipIndex = angleDeg(frettingHand[5], frettingHand[6], frettingHand[7]);
    const pipMiddle = angleDeg(frettingHand[9], frettingHand[10], frettingHand[11]);
    const pipRing = angleDeg(frettingHand[13], frettingHand[14], frettingHand[15]);
    const pipPinky = angleDeg(frettingHand[17], frettingHand[18], frettingHand[19]);
    const avgPip = Math.round((pipIndex + pipMiddle + pipRing + pipPinky) / 4);

    if (avgPip > 158) {
      warningLandmarks.push(6, 10, 14, 18);
      checks.push({
        id: 'curl',
        label: 'Округление пальцев («молоточки»)',
        status: 'fix',
        score: 42,
        valueText: `${avgPip}° (плоско)`,
        advice:
          'Пальцы слишком выпрямлены — согните их дугой и давите самым кончиком подушечки, чтобы не глушить соседние струны.',
      });
    } else if (avgPip > 146) {
      warningLandmarks.push(10, 14);
      checks.push({
        id: 'curl',
        label: 'Округление пальцев («молоточки»)',
        status: 'warn',
        score: 74,
        valueText: `${avgPip}° (чуть согнуть)`,
        advice:
          'Хорошо, но можно чуть сильнее округлить суставы — представьте, что держите в ладони маленький мячик.',
      });
    } else if (avgPip < 72) {
      checks.push({
        id: 'curl',
        label: 'Округление пальцев («молоточки»)',
        status: 'warn',
        score: 72,
        valueText: `${avgPip}° (сжато)`,
        advice:
          'Кисть сжата слишком сильно — чуть расслабьте пальцы и раскройте ладонь навстречу грифу.',
      });
    } else {
      checks.push({
        id: 'curl',
        label: 'Округление пальцев («молоточки»)',
        status: 'good',
        score: 96,
        valueText: `${avgPip}° (идеально)`,
        advice: 'Отличная дуга пальцев! Струны под ними звучат свободно и чисто.',
      });
    }
  } else {
    checks.push({
      id: 'curl',
      label: 'Округление пальцев («молоточки»)',
      status: 'missing',
      score: 0,
      valueText: 'Не видно кисть',
      advice: `Покажите ${frettingSide} руку на грифе в кадр камеры.`,
    });
  }

  // 2) Hand Grouping & "Flying Pinky" Control
  if (frettingHand) {
    const palmWidth = Math.max(0.02, dist2D(frettingHand[5], frettingHand[17]));
    const spreadSpan = dist2D(frettingHand[8], frettingHand[20]) / palmWidth;
    const pinkyGap = dist2D(frettingHand[16], frettingHand[20]) / palmWidth;
    const pinkyExtension = angleDeg(frettingHand[17], frettingHand[18], frettingHand[19]);

    if (pinkyGap > 0.92 && pinkyExtension > 160) {
      warningLandmarks.push(18, 19, 20);
      checks.push({
        id: 'grouping',
        label: 'Группировка кисти (мизинец)',
        status: 'fix',
        score: 48,
        valueText: 'Мизинец «улетает»',
        advice:
          'Мизинец оттопырен в сторону — держите его расслабленным и близко к безымянному над ладами, чтобы быстрее перестраиваться.',
      });
    } else if (spreadSpan > 2.25) {
      warningLandmarks.push(8, 20);
      checks.push({
        id: 'grouping',
        label: 'Группировка кисти (мизинец)',
        status: 'warn',
        score: 72,
        valueText: 'Широкий разброс',
        advice:
          'Соберите пальцы компактнее (1 палец на 1 лад) — лишний размах замедляет смену нот и аккордов.',
      });
    } else {
      checks.push({
        id: 'grouping',
        label: 'Группировка кисти (мизинец)',
        status: 'good',
        score: 95,
        valueText: 'Собранная кисть',
        advice: 'Пальцы сгруппированы компактно и готовы к быстрому переходу!',
      });
    }
  } else {
    checks.push({
      id: 'grouping',
      label: 'Группировка кисти (мизинец)',
      status: 'missing',
      score: 0,
      valueText: '—',
      advice: 'Наведите камеру на руку на грифе.',
    });
  }

  // 3) Thumb Position (behind neck vs peeking high over top edge)
  if (frettingHand) {
    const thumbTip = frettingHand[4];
    const indexMcp = frettingHand[5];
    const middleMcp = frettingHand[9];
    const palmScale = Math.max(0.03, dist2D(frettingHand[0], middleMcp));
    // Lower Y means HIGHER on screen
    const thumbHeightAboveKnuckles = (indexMcp.y - thumbTip.y) / palmScale;

    if (isStrictClassical && thumbHeightAboveKnuckles > 0.25) {
      warningLandmarks.push(3, 4);
      checks.push({
        id: 'thumb',
        label: 'Большой палец за грифом',
        status: 'fix',
        score: 45,
        valueText: 'Выглядывает сверху',
        advice:
          'Для классики и гиталеле опустите большой палец на середину задней части грифа (напротив среднего пальца) — растяжка сразу увеличится!',
      });
    } else if (!isStrictClassical && thumbHeightAboveKnuckles > 0.58) {
      warningLandmarks.push(3, 4);
      checks.push({
        id: 'thumb',
        label: 'Большой палец за грифом',
        status: 'warn',
        score: 70,
        valueText: 'Слишком высоко',
        advice:
          'Большой палец слишком сильно закинут наверх — чуть опустите его, чтобы не зажимать ладонь и свободно дотягиваться до 5–6 струн.',
      });
    } else {
      checks.push({
        id: 'thumb',
        label: 'Большой палец за грифом',
        status: 'good',
        score: 95,
        valueText: 'Хороший упор',
        advice: isStrictClassical
          ? 'Большой палец правильно поддерживает гриф сзади!'
          : 'Удобная, свободная опора большого пальца.',
      });
    }
  } else {
    checks.push({
      id: 'thumb',
      label: 'Большой палец за грифом',
      status: 'missing',
      score: 0,
      valueText: '—',
      advice: 'Ожидание обнаружения кисти на грифе.',
    });
  }

  // 4) Wrist Alignment (forearm elbow -> wrist -> middle MCP angle)
  const frettingElbowIdx = leftHanded ? 14 : 13; // MediaPipe Pose: 13=left_elbow, 14=right_elbow
  const elbowPoint = poseLandmarks?.[frettingElbowIdx];
  if (frettingHand && isReliable(elbowPoint, yMax)) {
    // Глубину (z) не берём: у модели позы и модели кисти разные точки отсчёта
    const elbow = { ...elbowPoint, z: 0 };
    const wrist = { ...frettingHand[0], z: 0 };
    const midMcp = { ...frettingHand[9], z: 0 };
    const straightAngle = angleDeg(elbow, wrist, midMcp); // 180° = perfectly straight wrist
    const bendDeviation = Math.round(Math.abs(180 - straightAngle));

    if (bendDeviation > 48) {
      warningLandmarks.push(0);
      checks.push({
        id: 'wrist',
        label: 'Положение запястья',
        status: 'fix',
        score: 40,
        valueText: `Излом ${bendDeviation}°`,
        advice:
          'Сильный залом запястья! Приподнимите гриф гитары чуть выше (под 30°) и опустите локоть — рука сразу перестанет уставать.',
      });
    } else if (bendDeviation > 32) {
      warningLandmarks.push(0);
      checks.push({
        id: 'wrist',
        label: 'Положение запястья',
        status: 'warn',
        score: 74,
        valueText: `Изгиб ${bendDeviation}°`,
        advice:
          'Запястье слегка согнуто — постарайтесь выровнять предплечье и кисть в более плавную линию.',
      });
    } else {
      checks.push({
        id: 'wrist',
        label: 'Положение запястья',
        status: 'good',
        score: 97,
        valueText: `Ровно (${bendDeviation}°)`,
        advice: 'Безопасный и естественный угол запястья — никакого перенапряжения!',
      });
    }
  } else if (frettingHand) {
    // Без локтя угол не измерить: честно говорим об этом, а не ставим оценку наугад
    checks.push({
      id: 'wrist',
      label: 'Положение запястья',
      status: 'missing',
      score: 0,
      valueText: 'Локоть вне кадра',
      advice:
        'Отодвиньтесь чуть дальше, чтобы в кадр попал локоть — тогда проверю угол запястья.',
    });
  } else {
    checks.push({
      id: 'wrist',
      label: 'Положение запястья',
      status: 'missing',
      score: 0,
      valueText: '—',
      advice: 'Сядьте так, чтобы в кадре были плечи, локоть и кисть на грифе.',
    });
  }

  // 5) Shoulders & Relaxed Posture (from PoseLandmarker 11=left_shoulder, 12=right_shoulder)
  if (isReliable(poseLandmarks?.[11], yMax) && isReliable(poseLandmarks?.[12], yMax)) {
    const lSh = poseLandmarks![11];
    const rSh = poseLandmarks![12];
    const shoulderSpan = Math.max(0.08, dist2D(lSh, rSh));
    const tiltRatio = Math.abs(lSh.y - rSh.y) / shoulderSpan;
    const raisedSide = lSh.y < rSh.y ? 'Левое' : 'Правое';

    if (tiltRatio > 0.22) {
      checks.push({
        id: 'shoulders',
        label: 'Плечи и осанка',
        status: 'fix',
        score: 50,
        valueText: `${raisedSide} задрано`,
        advice: `${raisedSide} плечо сильно приподнято от напряжения — выдохните, опустите оба плеча на один уровень и не сутультесь над грифом!`,
      });
    } else if (tiltRatio > 0.13) {
      checks.push({
        id: 'shoulders',
        label: 'Плечи и осанка',
        status: 'warn',
        score: 76,
        valueText: 'Лёгкий перекос',
        advice: `${raisedSide} плечо чуть выше другого — расслабьте его и сядьте свободнее.`,
      });
    } else {
      checks.push({
        id: 'shoulders',
        label: 'Плечи и осанка',
        status: 'good',
        score: 96,
        valueText: 'Ровно и свободно',
        advice: 'Плечи расслаблены и на одном уровне — отличная гитарная посадка!',
      });
    }
  } else {
    checks.push({
      id: 'shoulders',
      label: 'Плечи и осанка',
      status: 'missing',
      score: 0,
      valueText: 'Плечи вне кадра',
      advice: 'Настройте камеру так, чтобы были видны оба плеча и гитара.',
    });
  }

  const { overallScore, headline, primaryAction } = summarizeChecks(checks);

  // Fuse Camera + Live Microphone!
  let combinedMicTip: string | null = null;
  if (micConnected && audioFrame.active) {
    if (audioFrame.buzzing) {
      const curlBad = checks.find((c) => c.id === 'curl' && c.status !== 'good');
      const wristBad = checks.find((c) => c.id === 'wrist' && c.status !== 'good');
      if (curlBad) {
        combinedMicTip =
          'Микрофон слышит дребезг + камера видит плоские пальцы: округлите пальцы дугой и прижмите ближе к порожку!';
      } else if (wristBad) {
        combinedMicTip =
          'Микрофон слышит слабый звук/дребезг + камера видит излом запястья: выровняйте кисть, чтобы появилось усилие в подушечках.';
      } else {
        combinedMicTip =
          'Поза рук хорошая, но струна слегка дребезжит — сдвиньте палец на 2–3 мм ближе к правому металлическому порожку лада.';
      }
    } else if (audioFrame.noteName && overallScore >= 85) {
      combinedMicTip = `Супер-связка: чистая нота ${audioFrame.noteName} + правильная постановка рук (${overallScore}%)!`;
    }
  }

  return {
    overallScore: clamp(overallScore, 0, 100),
    handsVisible: (frettingHand ? 1 : 0) + (pickingHand ? 1 : 0),
    frettingHandDetected: Boolean(frettingHand),
    pickingHandDetected: Boolean(pickingHand),
    poseDetected: Boolean(poseLandmarks),
    headline,
    primaryAction,
    combinedMicTip,
    checks,
    warningLandmarks,
  };
}

function summarizeChecks(
  checks: PostureCheckItem[]
): Pick<PostureAnalysisReport, 'overallScore' | 'headline' | 'primaryAction'> {
  // Compute overall score across visible checks
  const scoredChecks = checks.filter((c) => c.status !== 'missing');
  const overallScore =
    scoredChecks.length > 0
      ? Math.round(
          scoredChecks.reduce((acc, c) => acc + c.score, 0) / scoredChecks.length
        )
      : 0;

  // Pick top priority corrective tip
  const worstFix = checks.find((c) => c.status === 'fix');
  const worstWarn = checks.find((c) => c.status === 'warn');

  let headline = 'Покажите себя с гитарой в кадре';
  let primaryAction =
    'Сядьте на расстоянии вытянутой руки от камеры, чтобы были видны плечи и кисти на гитаре.';

  // Без руки на грифе нельзя ни хвалить, ни ставить общую оценку
  const handMissing = checks.some((c) => c.id === 'curl' && c.status === 'missing');
  if (handMissing && scoredChecks.length > 0 && !worstFix && !worstWarn) {
    return {
      overallScore: 0,
      headline: 'Плечи в порядке, не вижу руку на грифе',
      primaryAction: 'Поверните камеру или отодвиньтесь, чтобы кисть на грифе была видна целиком.',
    };
  }

  if (scoredChecks.length > 0) {
    if (worstFix) {
      headline = `Поправьте: ${worstFix.label.toLowerCase()}`;
      primaryAction = worstFix.advice;
    } else if (worstWarn) {
      headline = `Почти идеально! Чуть поправьте: ${worstWarn.label.toLowerCase()}`;
      primaryAction = worstWarn.advice;
    } else {
      headline = 'Отличная постановка рук и посадка! 🎸';
      primaryAction =
        'Запястье ровное, пальцы сгруппированы «молоточками», плечи расслаблены. Так держать!';
    }
  }

  return { overallScore, headline, primaryAction };
}

const STATUS_HOLD_MS = 700;
const LANDMARK_SMOOTHING = 0.45;

/**
 * Точки от нейросети дрожат, и на границе порога совет менялся бы несколько раз в секунду.
 * Сглаживаем точки, а новый вывод показываем, только если он продержался STATUS_HOLD_MS.
 */
export class PostureStabilizer {
  private smoothed = new Map<string, Landmark3D[]>();
  private shown = new Map<string, PostureCheckItem>();
  private pending = new Map<string, { status: CheckStatus; since: number }>();

  smooth(key: 'hand' | 'pose', points: Landmark3D[] | null): Landmark3D[] | null {
    const prev = this.smoothed.get(key);
    if (!points) {
      this.smoothed.delete(key);
      return null;
    }
    // Далёкий скачок — это другая рука или новое появление, а не дрожание
    const jumped = prev && dist2D(prev[0], points[0]) > 0.15;
    const next =
      !prev || jumped
        ? points
        : points.map((p, i) => ({
            ...p,
            x: prev[i].x + (p.x - prev[i].x) * LANDMARK_SMOOTHING,
            y: prev[i].y + (p.y - prev[i].y) * LANDMARK_SMOOTHING,
            z: prev[i].z + (p.z - prev[i].z) * LANDMARK_SMOOTHING,
          }));
    this.smoothed.set(key, next);
    return next;
  }

  stabilize(report: PostureAnalysisReport, now: number): PostureAnalysisReport {
    const checks = report.checks.map((check) => {
      const shown = this.shown.get(check.id);
      if (!shown || shown.status === check.status) {
        this.pending.delete(check.id);
        this.shown.set(check.id, check);
        return check;
      }
      const pending = this.pending.get(check.id);
      if (!pending || pending.status !== check.status) {
        this.pending.set(check.id, { status: check.status, since: now });
        return shown;
      }
      if (now - pending.since < STATUS_HOLD_MS) return shown;
      this.pending.delete(check.id);
      this.shown.set(check.id, check);
      return check;
    });
    return { ...report, checks, ...summarizeChecks(checks) };
  }

  reset(): void {
    this.smoothed.clear();
    this.shown.clear();
    this.pending.clear();
  }
}
