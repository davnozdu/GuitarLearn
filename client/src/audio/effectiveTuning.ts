import type { UserSettings } from '../../../shared/types';
import { INSTRUMENT_PRESETS } from './instrumentPresets';
import { TUNING_PRESETS, type TuningOffset } from './musicTheory';

const cache = new Map<string, TuningOffset>();

/**
 * Единый строй для тюнера, уроков, игр и эталонов: инструмент + каподастр + выбранный строй.
 * Для одинаковых настроек возвращается тот же объект, чтобы не сбрасывать useMemo/useEffect.
 */
export function getEffectiveTuning(
  settings: Pick<UserSettings, 'guitarType' | 'capoFret' | 'tuningPreset'>
): TuningOffset {
  const preset = TUNING_PRESETS[settings.tuningPreset] ?? TUNING_PRESETS.standard;
  const base = INSTRUMENT_PRESETS[settings.guitarType].tuningOffset + (settings.capoFret || 0);
  const shifts = Object.values(preset.stringOffsets);
  if (shifts.every((s) => s === shifts[0])) return base + shifts[0];

  const key = `${base}:${preset.id}`;
  let tuning = cache.get(key);
  if (tuning === undefined) {
    tuning = { base, perString: preset.stringOffsets };
    cache.set(key, tuning);
  }
  return tuning;
}
