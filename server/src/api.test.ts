import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, after } from 'node:test';
import { buildAppServer } from './index.js';
import { GuitarDb } from './db.js';
import { parseGuitarProBytes } from './gpImporter.js';
import {
  exportStepsToMidiBuffer,
  parseMidiBytes,
  parseTextNotesToTab,
} from './midiConverter.js';
import type { AppConfig } from './config.js';

function extractCookieHeader(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie || '';
  return raw.split(';')[0];
}

describe('GuitarLearn API & Auth', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guitarlearn-test-'));
  const config: AppConfig = {
    version: '1.0.0',
    dataDir: tmpDir,
    dbPath: path.join(tmpDir, 'test.sqlite'),
    certsDir: path.join(tmpDir, 'certs'),
    recordingsDir: path.join(tmpDir, 'recordings'),
    songsDir: path.join(tmpDir, 'songs'),
    clientDistDir: path.join(tmpDir, 'dist'),
    httpPort: 0,
    httpsPort: 0,
    enableTls: false,
    serverHost: 'localhost',
  };
  fs.mkdirSync(config.certsDir, { recursive: true });
  fs.mkdirSync(config.recordingsDir, { recursive: true });
  fs.mkdirSync(config.songsDir, { recursive: true });

  const db = new GuitarDb(config.dbPath);
  let sessionCookie = '';

  after(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('requires first-run admin setup and protects API routes', async () => {
    const app = await buildAppServer(config, db);

    // Health stays public for Docker HEALTHCHECK
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    assert.equal(health.statusCode, 200);
    assert.equal(health.json().ok, true);

    // Protected route blocked before setup
    const unauth = await app.inject({ method: 'GET', url: '/api/settings' });
    assert.equal(unauth.statusCode, 401);

    // Auth status reports setupRequired: true
    const status0 = await app.inject({ method: 'GET', url: '/api/auth/status' });
    assert.equal(status0.json().setupRequired, true);
    assert.equal(status0.json().authenticated, false);

    // Setup admin password
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'admin', password: 'secret123' },
    });
    assert.equal(setupRes.statusCode, 201);
    assert.equal(setupRes.json().authenticated, true);
    sessionCookie = extractCookieHeader(setupRes.headers['set-cookie']);
    assert.ok(sessionCookie.startsWith('gl_session='));

    // Second setup attempt must be rejected with 409
    const setupAgain = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'hacker', password: 'password999' },
    });
    assert.equal(setupAgain.statusCode, 409);

    // Login rejects wrong password and succeeds with right password
    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'wrong' },
    });
    assert.equal(badLogin.statusCode, 401);

    const goodLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'secret123' },
    });
    assert.equal(goodLogin.statusCode, 200);
    sessionCookie = extractCookieHeader(goodLogin.headers['set-cookie']);

    await app.close();
  });

  it('persists user settings when authenticated', async () => {
    const app = await buildAppServer(config, db);

    const initial = await app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: { cookie: sessionCookie },
    });
    assert.equal(initial.statusCode, 200);
    assert.equal(initial.json().leftHanded, false);

    const updated = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: { cookie: sessionCookie },
      payload: { leftHanded: true, defaultBpm: 90, inputChannel: 'right' },
    });
    assert.equal(updated.statusCode, 200);
    assert.equal(updated.json().leftHanded, true);
    assert.equal(updated.json().defaultBpm, 90);
    assert.equal(updated.json().inputChannel, 'right');

    // AI config persists and masks API key
    const savedAi = await app.inject({
      method: 'PUT',
      url: '/api/ai/config',
      headers: { cookie: sessionCookie },
      payload: {
        enabled: true,
        provider: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        apiKey: 'sk-1234567890abcdef',
      },
    });
    assert.equal(savedAi.statusCode, 200);
    assert.equal(savedAi.json().enabled, true);
    assert.equal(savedAi.json().hasApiKey, true);
    assert.equal(savedAi.json().apiKeyPreview, 'sk-1••••cdef');
    assert.equal('apiKey' in savedAi.json(), false);

    await app.close();
  });

  it('saves practice sessions and computes progress stats', async () => {
    const app = await buildAppServer(config, db);

    const res = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      headers: { cookie: sessionCookie },
      payload: {
        lessonId: 'open-strings',
        lessonTitle: 'Открытые струны',
        category: 'basics',
        mode: 'wait',
        bpm: 72,
        durationSec: 120,
        totalNotes: 12,
        cleanHits: 10,
        accuracy: 83,
        avgClarity: 0.91,
        avgCentsOff: 12,
        problemNotes: [
          {
            string: 6,
            fret: 1,
            noteName: 'F2',
            hits: 2,
            misses: 2,
            avgCentsOff: 22,
            avgClarity: 0.72,
          },
        ],
      },
    });
    assert.equal(res.statusCode, 201);

    const stats = await app.inject({
      method: 'GET',
      url: '/api/stats',
      headers: { cookie: sessionCookie },
    });
    assert.equal(stats.statusCode, 200);
    const body = stats.json();
    assert.equal(body.totalSessions, 1);
    assert.equal(body.streakDays, 1);
    assert.equal(body.completedLessonIds.includes('open-strings'), true);
    assert.equal(body.bestBpmByLesson['open-strings'], 72);
    assert.equal(body.topProblemNotes[0].noteName, 'F2');

    await app.close();
  });

  it('creates and deletes custom songs and supports password change + logout', async () => {
    const app = await buildAppServer(config, db);

    const created = await app.inject({
      method: 'POST',
      url: '/api/songs',
      headers: { cookie: sessionCookie },
      payload: {
        title: 'Мой первый рифф',
        subtitle: 'Простая мелодия на 6-й струне',
        category: 'custom',
        difficulty: 'beginner',
        bpm: 80,
        description: 'Тестовый рифф',
        tips: ['Держи палец ближе к ладу'],
        steps: [
          { string: 6, fret: 0, finger: 0 },
          { string: 6, fret: 3, finger: 3 },
          { string: 6, fret: 5, finger: 4 },
        ],
      },
    });
    assert.equal(created.statusCode, 201);
    const id = created.json().id;

    const list = await app.inject({
      method: 'GET',
      url: '/api/songs',
      headers: { cookie: sessionCookie },
    });
    assert.equal(list.json().length, 1);

    const del = await app.inject({
      method: 'DELETE',
      url: `/api/songs/${id}`,
      headers: { cookie: sessionCookie },
    });
    assert.equal(del.statusCode, 200);

    // Change password
    const change = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: { cookie: sessionCookie },
      payload: { currentPassword: 'secret123', newPassword: 'newpassword456' },
    });
    assert.equal(change.statusCode, 200);
    const refreshedCookie = extractCookieHeader(change.headers['set-cookie']);

    // Old cookie invalidated, new cookie works
    const oldCheck = await app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: { cookie: sessionCookie },
    });
    assert.equal(oldCheck.statusCode, 401);

    const newCheck = await app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: { cookie: refreshedCookie },
    });
    assert.equal(newCheck.statusCode, 200);

    // Logout clears session
    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: refreshedCookie },
    });
    assert.equal(logout.statusCode, 200);

    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: { cookie: refreshedCookie },
    });
    assert.equal(afterLogout.statusCode, 401);

    await app.close();
  });

  it('parses Guitar Pro / AlphaTex tablature with correct 6-string mapping', () => {
    const tex = '\\title "Test Riff" \\tempo 96 . :4 0.6 3.6 0.1';
    const parsed = parseGuitarProBytes(new TextEncoder().encode(tex), 'test.tex');
    assert.equal(parsed.title, 'Test Riff');
    assert.equal(parsed.bpm, 96);
    assert.equal(parsed.tracks.length, 1);
    assert.deepEqual(
      parsed.tracks[0].steps.map((s) => [s.string, s.fret]),
      [
        [6, 0],
        [6, 3],
        [1, 0],
      ]
    );
  });

  it('converts Russian/Latin text notes to guitar tab and round-trips MIDI (.mid)', () => {
    const conv = parseTextNotesToTab('Ми4 Фа#4 Соль4 Ля4 Си4');
    assert.equal(conv.steps.length, 5);
    assert.ok(conv.steps.every((s) => s.string >= 1 && s.string <= 6 && s.fret >= 0));

    const midiBuf = exportStepsToMidiBuffer(conv.steps, {
      title: 'Test Melody',
      bpm: 100,
    });
    assert.equal(midiBuf.subarray(0, 4).toString('ascii'), 'MThd');

    const parsed = parseMidiBytes(new Uint8Array(midiBuf), 'test.mid');
    assert.equal(parsed.bpm, 100);
    assert.equal(parsed.tracks.length, 1);
    assert.equal(parsed.tracks[0].steps.length, 5);
  });

  it('stores and lists guitarist diary entries in SQLite', () => {
    const created = db.createDiaryEntry({
      mood: 'great',
      text: 'Сегодня Em -> Am впервые получился чисто!',
      lessonTitle: 'Битва аккордов',
    });
    assert.ok(created.id.startsWith('diary-'));
    const list = db.listDiaryEntries();
    assert.equal(list.length, 1);
    assert.equal(list[0].mood, 'great');
    assert.equal(db.deleteDiaryEntry(created.id), true);
  });

  it('stores and lists karaoke chord songs in SQLite', () => {
    const created = db.createChordSong({
      title: 'Тестовая песня',
      artist: 'Народная',
      bpm: 86,
      capo: 2,
      strummingPattern: 'Шестёрка',
      content: '[Am]Привет, [C]гитара!',
    });
    assert.ok(created.id.startsWith('ksong-'));
    const all = db.listChordSongs();
    assert.equal(all.length, 1);
    assert.equal(all[0].capo, 2);
    assert.equal(db.deleteChordSong(created.id), true);
  });
});
