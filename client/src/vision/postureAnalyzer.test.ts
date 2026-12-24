import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  PostureStabilizer,
  analyzeGuitarPosture,
  assignGuitarHands,
  type Landmark3D,
} from './postureAnalyzer';

const W = 1280;
const H = 720;
const silent = { active: false, buzzing: false, noteName: null };

/** Точка в пикселях -> нормированные координаты MediaPipe */
const px = (x: number, y: number, visibility?: number): Landmark3D => ({ x: x / W, y: y / H, z: 0, visibility });

/** Кисть, у которой все средние суставы согнуты на заданный угол */
function hand(angle: number, x0 = 800, y0 = 400): Landmark3D[] {
  const pts: Landmark3D[] = Array.from({ length: 21 }, () => px(x0, y0));
  pts[4] = px(x0 - 40, y0 - 40);
  const rad = (angle * Math.PI) / 180;
  [5, 9, 13, 17].forEach((mcp, i) => {
    const x = x0 + i * 25;
    pts[mcp] = px(x, y0 - 100);
    pts[mcp + 1] = px(x, y0 - 150);
    const dx = Math.sin(rad) * 30;
    const dy = Math.cos(rad) * 30;
    pts[mcp + 2] = px(x + dx, y0 - 150 + dy);
    pts[mcp + 3] = px(x + dx * 1.5, y0 - 150 + dy * 1.5);
  });
  return pts;
}

const analyze = (frettingHand: Landmark3D[] | null, poseLandmarks: Landmark3D[] | null = null) =>
  analyzeGuitarPosture({
    frettingHand, poseLandmarks, pickingHand: null, guitarType: 'acoustic', leftHanded: false,
    audioFrame: silent, micConnected: false, videoWidth: W, videoHeight: H,
  });
const check = (r: ReturnType<typeof analyze>, id: string) => r.checks.find((c) => c.id === id)!;

test('версия wasm с CDN совпадает с установленной библиотекой', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const src = readFileSync(new URL('./landmarkers.ts', import.meta.url), 'utf8');
  const cdn = src.match(/TASKS_VISION_VERSION = '([^']+)'/)?.[1];
  assert.equal(pkg.dependencies['@mediapipe/tasks-vision'], cdn);
  const bundle = readFileSync(
    new URL('../../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', import.meta.url),
    'utf8'
  );
  assert.ok(!bundle.includes('odml.pa.googleapis.com'), 'библиотека не должна слать телеметрию');
});

test('углы суставов считаются в реальных пропорциях кадра 16:9', () => {
  for (const angle of [90, 120, 135, 150]) {
    assert.ok(Math.abs(parseInt(check(analyze(hand(angle)), 'curl').valueText, 10) - angle) <= 1);
  }
  assert.equal(check(analyze(hand(130)), 'curl').status, 'good');
  assert.equal(check(analyze(hand(172)), 'curl').status, 'fix');
});

test('локоть и плечи за кадром не оцениваются наугад', () => {
  const pose = Array.from({ length: 33 }, () => px(600, 300, 0.1));
  const r = analyze(hand(130), pose);
  assert.equal(check(r, 'wrist').status, 'missing');
  assert.equal(check(r, 'shoulders').status, 'missing');
  pose[11] = px(800, 300, 0.99);
  pose[12] = px(400, 300, 0.99);
  assert.equal(check(analyze(hand(130), pose), 'shoulders').status, 'good');
});

test('без руки в кадре не хвалит постановку рук', () => {
  const pose = Array.from({ length: 33 }, () => px(600, 300, 0.1));
  pose[11] = px(800, 300, 0.99);
  pose[12] = px(400, 300, 0.99);
  const r = analyze(null, pose);
  assert.equal(r.overallScore, 0);
  assert.match(r.headline, /не вижу руку/);
});

test('одинокая правая рука не принимается за руку на грифе', () => {
  const label = (categoryName: string) => [[{ categoryName, score: 0.95 }]];
  assert.equal(assignGuitarHands([hand(130, 800)], label('Right'), false).frettingIdx, -1);
  assert.equal(assignGuitarHands([hand(130, 500)], label('Left'), false).frettingIdx, 0);
  assert.equal(assignGuitarHands([hand(130, 500)], label('Right'), true).frettingIdx, 0);
});

test('совет не мигает, когда угол дрожит на границе порога', () => {
  const s = new PostureStabilizer();
  const seen: string[] = [];
  for (let i = 0; i < 60; i++) {
    const r = s.stabilize(analyze(hand(i % 2 ? 145 : 148)), i * 33);
    seen.push(check(r, 'curl').status);
  }
  assert.equal(new Set(seen).size, 1);
  let last = '';
  for (let i = 0; i < 30; i++) last = check(s.stabilize(analyze(hand(172)), 2000 + i * 33), 'curl').status;
  assert.equal(last, 'fix');
});
