import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, after } from 'node:test';
import { buildAppServer } from './index.js';
import { GuitarDb } from './db.js';
import { parseGuitarProBytes } from './gpImporter.js';
import type { AppConfig } from './config.js';

describe('GuitarLearn API', () => {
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

  after(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns health and persists user settings', async () => {
    const app = await buildAppServer(config, db);

    const health = await app.inject({ method: 'GET', url: '/api/health' });
    assert.equal(health.statusCode, 200);
    assert.equal(health.json().ok, true);

    const initial = await app.inject({ method: 'GET', url: '/api/settings' });
    assert.equal(initial.statusCode, 200);
    assert.equal(initial.json().leftHanded, false);

    const updated = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { leftHanded: true, defaultBpm: 90, inputChannel: 'right' },
    });
    assert.equal(updated.statusCode, 200);
    assert.equal(updated.json().leftHanded, true);
    assert.equal(updated.json().defaultBpm, 90);
    assert.equal(updated.json().inputChannel, 'right');

    await app.close();
  });

  it('saves practice sessions and computes progress stats', async () => {
    const app = await buildAppServer(config, db);

    const res = await app.inject({
      method: 'POST',
      url: '/api/sessions',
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

    const stats = await app.inject({ method: 'GET', url: '/api/stats' });
    assert.equal(stats.statusCode, 200);
    const body = stats.json();
    assert.equal(body.totalSessions, 1);
    assert.equal(body.streakDays, 1);
    assert.equal(body.completedLessonIds.includes('open-strings'), true);
    assert.equal(body.topProblemNotes[0].noteName, 'F2');

    await app.close();
  });

  it('creates and deletes custom songs', async () => {
    const app = await buildAppServer(config, db);

    const created = await app.inject({
      method: 'POST',
      url: '/api/songs',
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

    const list = await app.inject({ method: 'GET', url: '/api/songs' });
    assert.equal(list.json().length, 1);

    const del = await app.inject({ method: 'DELETE', url: `/api/songs/${id}` });
    assert.equal(del.statusCode, 200);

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
});
