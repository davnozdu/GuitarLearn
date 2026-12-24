import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SETTINGS } from '../../../shared/types';
import { MicCalibration, type CalibrationState } from './micCalibration';
import {
  applyMicProfile,
  detectDeviceKind,
  loadMicProfile,
  saveMicProfile,
  splitSettingsPatch,
} from './micProfile';

const STRINGS = [40, 45, 50, 55, 59, 64].map((midi, i) => ({ stringNumber: 6 - i, midi }));
const STEP = 30;

/** Прогон калибровки: level — громкость щипка, noise — шум комнаты (без усиления) */
function run(opts: {
  noise: number;
  level: number;
  strumPeak?: number;
  heard?: (midi: number) => number | null;
  bumpInSilence?: boolean;
}): { state: CalibrationState; hints: string[] } {
  const cal = new MicCalibration(STRINGS);
  const hints: string[] = [];
  let t = 1000;
  const push = (rawRms: number, midi: number | null, rawPeak = rawRms * 3) => {
    cal.push({ timestamp: (t += STEP), rawRms, rawPeak, midi, clarity: midi === null ? 0.3 : 0.95 });
    hints.push(cal.state.hint);
  };
  if (opts.bumpInSilence) for (let i = 0; i < 115; i++) push(i % 4 === 0 ? 0.05 : opts.noise, null);
  for (let guard = 0; cal.state.phase === 'quiet' && guard < 400; guard++) push(opts.noise, null);
  for (let guard = 0; cal.state.phase === 'strings' && guard < 12; guard++) {
    const { midi } = cal.state.target!;
    const heard = opts.heard ? opts.heard(midi) : midi;
    for (let i = 0; i < 45; i++) push(opts.noise + opts.level * Math.exp(-i / 25), heard);
    if (cal.state.target?.midi === midi) cal.skip();
  }
  for (let i = 0; i < 20; i++) push(opts.noise, null);
  for (let i = 0; i < 40 && cal.state.phase === 'strum'; i++) {
    push(opts.level * 1.8, null, opts.strumPeak ?? opts.level * 5);
  }
  return { state: cal.state, hints };
}

test('тихий телефон получает больше усиления, чем громкий ноутбук', () => {
  const phone = run({ noise: 0.0006, level: 0.02 }).state.result!;
  const laptop = run({ noise: 0.001, level: 0.12 }).state.result!;
  assert.ok(phone.tuning.inputGain > laptop.tuning.inputGain * 2);
  assert.equal(phone.quality, 'great');
  assert.equal(laptop.quality, 'great');
});

test('порог лежит между шумом комнаты и затухающей струной', () => {
  for (const [noise, level] of [[0.0005, 0.01], [0.002, 0.05], [0.004, 0.04]]) {
    const { tuning } = run({ noise, level }).state.result!;
    assert.ok(tuning.noiseGate > noise * tuning.inputGain, `шум ${noise}`);
    assert.ok(tuning.noiseGate < (noise + level * Math.exp(-1)) * tuning.inputGain, `струна ${level}`);
  }
});

test('шумная комната и перегрузка попадают в результат', () => {
  assert.equal(run({ noise: 0.02, level: 0.05 }).state.result!.quality, 'poor');
  const loud = run({ noise: 0.001, level: 0.2, strumPeak: 1 }).state.result!;
  assert.equal(loud.clipping, true);
  assert.equal(loud.quality, 'good');
});

test('расстроенная гитара и октава вместо основного тона не мешают калибровке', () => {
  const r = run({ noise: 0.001, level: 0.05, heard: (m) => (m === 40 ? 52 : m - 1) }).state;
  assert.equal(r.phase, 'done');
  assert.deepEqual(r.result!.weakStrings, []);
});

test('не расслышанная струна попадает в слабые, чужая даёт подсказку', () => {
  const { state, hints } = run({ noise: 0.001, level: 0.05, heard: (m) => (m === 40 ? 47 : m) });
  assert.deepEqual(state.result!.weakStrings, [6]);
  assert.ok(hints.includes('other-string'));
});

test('звуки во время замера тишины: просим тишины и повторяем замер', () => {
  const { state, hints } = run({ noise: 0.001, level: 0.05, bumpInSilence: true });
  assert.ok(hints.includes('too-loud'));
  assert.equal(state.phase, 'done');
});

test('ни одной струны не слышно — честная неудача', () => {
  assert.equal(run({ noise: 0.001, level: 0.05, heard: () => null }).state.phase, 'failed');
});

test('профиль свой у каждого входа и гитары, общие настройки не меняются', () => {
  const data = new Map<string, string>();
  const store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
  saveMicProfile('Default - iPhone Microphone', 'classical', { inputGain: 3.2 }, store);
  assert.equal(loadMicProfile('iPhone Microphone', 'classical', store)?.inputGain, 3.2);
  assert.equal(loadMicProfile('iPhone Microphone', 'electric', store), null);
  assert.equal(loadMicProfile('AirPods', 'classical', store), null);
  const merged = applyMicProfile(DEFAULT_SETTINGS, { inputGain: 3.2 });
  assert.equal(merged.inputGain, 3.2);
  assert.equal(merged.noiseGate, DEFAULT_SETTINGS.noiseGate);

  data.set('guitarlearn_mic_profiles', '{битый json');
  assert.equal(loadMicProfile('iPhone Microphone', 'classical', store), null);
});

test('микрофонные настройки отделяются от общих, кроме смены гитары', () => {
  assert.deepEqual(splitSettingsPatch({ inputGain: 2, capoFret: 1 }), {
    shared: { capoFret: 1 },
    mic: { inputGain: 2 },
  });
  const preset = { guitarType: 'electric' as const, inputGain: 1.8 };
  assert.deepEqual(splitSettingsPatch(preset), { shared: preset, mic: {} });
});

test('тип устройства: телефон, планшет (включая iPad в режиме Mac) и компьютер', () => {
  const kind = (userAgent: string, maxTouchPoints = 0) => detectDeviceKind({ userAgent, maxTouchPoints });
  assert.equal(kind('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5), 'phone');
  assert.equal(kind('Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140 Mobile Safari', 5), 'phone');
  assert.equal(kind('Mozilla/5.0 (Linux; Android 15; SM-X910) Chrome/140 Safari', 5), 'tablet');
  assert.equal(kind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'tablet');
  assert.equal(kind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0), 'computer');
  assert.equal(kind('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10), 'computer');
});
