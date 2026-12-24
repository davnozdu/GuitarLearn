import type { GuitarType, UserSettings } from '../../../shared/types';
import type { CalibrationQuality, MicTuning } from './micCalibration';

/**
 * Один сервер открывают с ноутбука, планшета и телефона, а микрофоны у них разные. Поэтому
 * усиление и пороги хранятся в браузере устройства, отдельно для каждого входа и гитары.
 */
export interface MicProfile extends Partial<MicTuning> {
  calibratedAt?: string;
  quality?: CalibrationQuality;
}

const PROFILES_KEY = 'guitarlearn_mic_profiles';
const LAST_INPUT_KEY = 'guitarlearn_mic_last_input';
const MIC_KEYS = ['inputGain', 'noiseGate', 'minClarity'] as const;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Chrome показывает один и тот же микрофон как «Default - X» и «X» */
export function normalizeInputLabel(label: string): string {
  return label.replace(/^(default|communications|по умолчанию|связь)\s+[-–—]\s+/i, '').trim();
}

const profileKey = (input: string, guitar: GuitarType) => `${normalizeInputLabel(input)}|${guitar}`;

function readAll(store: Store | null): Record<string, MicProfile> {
  try {
    const parsed: unknown = JSON.parse(store?.getItem(PROFILES_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, MicProfile>)
      : {};
  } catch {
    return {};
  }
}

export function loadMicProfile(
  input: string,
  guitar: GuitarType,
  store: Store | null = browserStore()
): MicProfile | null {
  return input ? (readAll(store)[profileKey(input, guitar)] ?? null) : null;
}

export function saveMicProfile(
  input: string,
  guitar: GuitarType,
  patch: MicProfile,
  store: Store | null = browserStore()
): void {
  if (!input) return;
  const all = readAll(store);
  const key = profileKey(input, guitar);
  all[key] = { ...all[key], ...patch };
  try {
    store?.setItem(PROFILES_KEY, JSON.stringify(all));
  } catch {
    // Приватный режим: профиль просто не переживёт перезагрузку
  }
}

export function loadLastInput(store: Store | null = browserStore()): string {
  try {
    return store?.getItem(LAST_INPUT_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveLastInput(input: string, store: Store | null = browserStore()): void {
  try {
    store?.setItem(LAST_INPUT_KEY, input);
  } catch {
    // не критично
  }
}

export function applyMicProfile(settings: UserSettings, profile: MicProfile | null): UserSettings {
  if (!profile) return settings;
  const next = { ...settings };
  for (const key of MIC_KEYS) {
    const value = profile[key];
    if (typeof value === 'number' && Number.isFinite(value)) next[key] = value;
  }
  return next;
}

/**
 * Делит изменение на общее (сервер) и микрофонное (это устройство). Смена гитары приносит
 * заводские значения микрофона: они остаются общими и не затирают калибровку.
 */
export function splitSettingsPatch(patch: Partial<UserSettings>): {
  shared: Partial<UserSettings>;
  mic: Partial<MicTuning>;
} {
  if (patch.guitarType !== undefined) return { shared: patch, mic: {} };
  const shared = { ...patch };
  const mic: Partial<MicTuning> = {};
  for (const key of MIC_KEYS) {
    if (patch[key] === undefined) continue;
    mic[key] = patch[key];
    delete shared[key];
  }
  return { shared, mic };
}

export type DeviceKind = 'phone' | 'tablet' | 'computer';

export function detectDeviceKind(
  nav: { userAgent: string; maxTouchPoints?: number } = navigator
): DeviceKind {
  const ua = nav.userAgent;
  if (/iPhone|iPod/.test(ua) || (/Android/.test(ua) && /Mobile/.test(ua))) return 'phone';
  // iPad по умолчанию представляется Mac, но у Mac нет сенсорного экрана
  if (/iPad|Android|Tablet/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1)) {
    return 'tablet';
  }
  return 'computer';
}

export function isWirelessHeadset(input: string): boolean {
  return /airpods|bluetooth|hands-?free|headset|buds|гарнитур/i.test(input);
}

export function isUsbInterface(input: string): boolean {
  return /usb|scarlett|focusrite|irig|audio codec|interface|behringer|umc\d/i.test(input);
}
