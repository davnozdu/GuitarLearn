import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_SETTINGS,
  type AiProviderPreset,
  type ChordSong,
  type CreateSessionPayload,
  type DiaryEntry,
  type DiaryMood,
  type Lesson,
  type NoteAttemptStat,
  type PracticeSession,
  type ProgressStats,
  type RecordingItem,
  type UserSettings,
} from '../../shared/types.js';

export interface StoredAiConfig {
  enabled: boolean;
  provider: AiProviderPreset;
  baseUrl: string;
  model: string;
  apiKey: string;
  temperature: number;
}

export const DEFAULT_AI_CONFIG: StoredAiConfig = {
  enabled: false,
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  apiKey: '',
  temperature: 0.5,
};

export class GuitarDb {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS practice_sessions (
        id TEXT PRIMARY KEY,
        lesson_id TEXT NOT NULL,
        lesson_title TEXT NOT NULL,
        category TEXT NOT NULL,
        mode TEXT NOT NULL,
        bpm INTEGER NOT NULL,
        duration_sec REAL NOT NULL,
        total_notes INTEGER NOT NULL,
        clean_hits INTEGER NOT NULL,
        accuracy REAL NOT NULL,
        avg_clarity REAL NOT NULL,
        avg_cents_off REAL NOT NULL,
        problem_notes_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_created_at
        ON practice_sessions (created_at DESC);

      CREATE TABLE IF NOT EXISTS recordings (
        id TEXT PRIMARY KEY,
        lesson_id TEXT NOT NULL,
        lesson_title TEXT NOT NULL,
        filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        duration_sec REAL NOT NULL,
        size_bytes INTEGER NOT NULL,
        bpm INTEGER NOT NULL,
        accuracy REAL,
        avg_clarity REAL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_recordings_created_at
        ON recordings (created_at DESC);

      CREATE TABLE IF NOT EXISTS custom_songs (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'custom',
        difficulty TEXT NOT NULL DEFAULT 'beginner',
        bpm INTEGER NOT NULL DEFAULT 72,
        description TEXT NOT NULL DEFAULT '',
        tips_json TEXT NOT NULL DEFAULT '[]',
        steps_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_auth (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        username TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires
        ON auth_sessions (expires_at);

      CREATE TABLE IF NOT EXISTS diary_entries (
        id TEXT PRIMARY KEY,
        mood TEXT NOT NULL DEFAULT 'good',
        text TEXT NOT NULL,
        lesson_title TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_diary_created_at
        ON diary_entries (created_at DESC);

      CREATE TABLE IF NOT EXISTS chord_songs (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        artist TEXT NOT NULL DEFAULT '',
        bpm INTEGER NOT NULL DEFAULT 84,
        capo INTEGER NOT NULL DEFAULT 0,
        strumming_pattern TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_chord_songs_created_at
        ON chord_songs (created_at DESC);
    `);
  }

  close(): void {
    this.db.close();
  }

  // ---- Settings ----
  getSettings(): UserSettings {
    const row = this.db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('user_settings') as { value: string } | undefined;

    if (!row) {
      return { ...DEFAULT_SETTINGS };
    }

    try {
      const parsed = JSON.parse(row.value) as Partial<UserSettings>;
      return { ...DEFAULT_SETTINGS, ...parsed };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  saveSettings(patch: Partial<UserSettings>): UserSettings {
    const merged: UserSettings = { ...this.getSettings(), ...patch };
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run('user_settings', JSON.stringify(merged), now);
    return merged;
  }

  // ---- Practice Sessions & Stats ----
  createSession(input: CreateSessionPayload): PracticeSession {
    const num = (v: unknown, min: number, max: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min;
    };
    const payload: CreateSessionPayload = {
      ...input,
      category: input.category || 'custom',
      mode: input.mode || 'wait',
      bpm: Math.round(num(input.bpm, 0, 999)),
      durationSec: num(input.durationSec, 0, 86_400),
      totalNotes: Math.round(num(input.totalNotes, 0, 1e6)),
      cleanHits: Math.round(num(input.cleanHits, 0, 1e6)),
      accuracy: num(input.accuracy, 0, 100),
      avgClarity: num(input.avgClarity, 0, 1),
      avgCentsOff: num(input.avgCentsOff, 0, 1200),
      problemNotes: Array.isArray(input.problemNotes) ? input.problemNotes : [],
    };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO practice_sessions (
          id, lesson_id, lesson_title, category, mode, bpm,
          duration_sec, total_notes, clean_hits, accuracy,
          avg_clarity, avg_cents_off, problem_notes_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        payload.lessonId,
        payload.lessonTitle,
        payload.category,
        payload.mode,
        payload.bpm,
        payload.durationSec,
        payload.totalNotes,
        payload.cleanHits,
        payload.accuracy,
        payload.avgClarity,
        payload.avgCentsOff,
        JSON.stringify(payload.problemNotes),
        createdAt
      );

    return {
      id,
      ...payload,
      createdAt,
    };
  }

  listSessions(limit = 50): PracticeSession[] {
    const rows = this.db
      .prepare('SELECT * FROM practice_sessions ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];

    return rows.map((row) => ({
      id: String(row.id),
      lessonId: String(row.lesson_id),
      lessonTitle: String(row.lesson_title),
      category: String(row.category) as PracticeSession['category'],
      mode: String(row.mode) as PracticeSession['mode'],
      bpm: Number(row.bpm),
      durationSec: Number(row.duration_sec),
      totalNotes: Number(row.total_notes),
      cleanHits: Number(row.clean_hits),
      accuracy: Number(row.accuracy),
      avgClarity: Number(row.avg_clarity),
      avgCentsOff: Number(row.avg_cents_off),
      problemNotes: safeJsonParse<NoteAttemptStat[]>(String(row.problem_notes_json), []),
      createdAt: String(row.created_at),
    }));
  }

  /** tzOffsetMin — Date.getTimezoneOffset() ученика: «сегодня» считается по его часам, а не по UTC */
  getProgressStats(tzOffsetMin = 0): ProgressStats {
    const dayKey = (ms: number) => new Date(ms - tzOffsetMin * 60_000).toISOString().slice(0, 10);
    const DAY_MS = 86_400_000;
    const now = Date.now();
    const sessions = this.listSessions(-1); // SQLite: LIMIT -1 — без ограничения
    const totalSessions = sessions.length;
    const totalPracticeMinutes = Math.round(
      sessions.reduce((acc, s) => acc + s.durationSec, 0) / 60
    );
    const averageAccuracy =
      totalSessions > 0
        ? Math.round(sessions.reduce((acc, s) => acc + s.accuracy, 0) / totalSessions)
        : 0;

    const completedLessonIds = Array.from(
      new Set(sessions.filter((s) => s.accuracy >= 70).map((s) => s.lessonId))
    );

    const bestBpmByLesson: Record<string, number> = {};
    for (const s of sessions) {
      if (s.accuracy >= 80) {
        const prev = bestBpmByLesson[s.lessonId] ?? 0;
        if (s.bpm > prev) bestBpmByLesson[s.lessonId] = s.bpm;
      }
    }

    // Daily stats (last 14 days)
    const dailyMap = new Map<string, { sec: number; accSum: number; count: number }>();
    for (const s of sessions) {
      const date = dayKey(Date.parse(s.createdAt));
      const entry = dailyMap.get(date) ?? { sec: 0, accSum: 0, count: 0 };
      entry.sec += s.durationSec;
      entry.accSum += s.accuracy;
      entry.count += 1;
      dailyMap.set(date, entry);
    }

    const dailyMinutes: { date: string; minutes: number; accuracy: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const key = dayKey(now - i * DAY_MS);
      const val = dailyMap.get(key);
      dailyMinutes.push({
        date: key,
        minutes: val ? Math.max(1, Math.round(val.sec / 60)) : 0,
        accuracy: val ? Math.round(val.accSum / val.count) : 0,
      });
    }

    // Streak calculation (consecutive days ending today or yesterday)
    let streakDays = 0;
    let cursor = dailyMap.has(dayKey(now)) ? now : now - DAY_MS;
    while (dailyMap.has(dayKey(cursor))) {
      streakDays += 1;
      cursor -= DAY_MS;
    }

    // Aggregate top problem notes
    const problemMap = new Map<
      string,
      { string: number; fret: number; noteName: string; hits: number; misses: number; centsSum: number; claritySum: number; count: number }
    >();
    for (const s of sessions.slice(0, 30)) {
      for (const pn of s.problemNotes) {
        const key = `${pn.string}:${pn.fret}`;
        const existing = problemMap.get(key) ?? {
          string: pn.string,
          fret: pn.fret,
          noteName: pn.noteName,
          hits: 0,
          misses: 0,
          centsSum: 0,
          claritySum: 0,
          count: 0,
        };
        existing.hits += pn.hits;
        existing.misses += pn.misses;
        existing.centsSum += pn.avgCentsOff;
        existing.claritySum += pn.avgClarity;
        existing.count += 1;
        problemMap.set(key, existing);
      }
    }

    const topProblemNotes: NoteAttemptStat[] = Array.from(problemMap.values())
      .map((item) => ({
        string: item.string,
        fret: item.fret,
        noteName: item.noteName,
        hits: item.hits,
        misses: item.misses,
        avgCentsOff: Math.round(item.centsSum / item.count),
        avgClarity: Number((item.claritySum / item.count).toFixed(2)),
      }))
      .sort((a, b) => b.misses - a.misses || b.avgCentsOff - a.avgCentsOff)
      .slice(0, 6);

    return {
      totalSessions,
      totalPracticeMinutes,
      streakDays,
      averageAccuracy,
      completedLessonIds,
      bestBpmByLesson,
      recentSessions: sessions.slice(0, 20),
      topProblemNotes,
      dailyMinutes,
    };
  }

  // ---- Recordings ----
  createRecording(rec: Omit<RecordingItem, 'audioUrl'>): RecordingItem {
    this.db
      .prepare(
        `INSERT INTO recordings (
          id, lesson_id, lesson_title, filename, mime_type,
          duration_sec, size_bytes, bpm, accuracy, avg_clarity, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rec.id,
        rec.lessonId,
        rec.lessonTitle,
        rec.filename,
        rec.mimeType,
        rec.durationSec,
        rec.sizeBytes,
        rec.bpm,
        rec.accuracy,
        rec.avgClarity,
        rec.notes,
        rec.createdAt
      );

    return {
      ...rec,
      audioUrl: `/api/recordings/${rec.id}/audio`,
    };
  }

  listRecordings(limit = 50): RecordingItem[] {
    const rows = this.db
      .prepare('SELECT * FROM recordings ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];

    return rows.map((row) => ({
      id: String(row.id),
      lessonId: String(row.lesson_id),
      lessonTitle: String(row.lesson_title),
      filename: String(row.filename),
      mimeType: String(row.mime_type),
      durationSec: Number(row.duration_sec),
      sizeBytes: Number(row.size_bytes),
      bpm: Number(row.bpm),
      accuracy: row.accuracy === null ? null : Number(row.accuracy),
      avgClarity: row.avg_clarity === null ? null : Number(row.avg_clarity),
      notes: String(row.notes ?? ''),
      createdAt: String(row.created_at),
      audioUrl: `/api/recordings/${String(row.id)}/audio`,
    }));
  }

  getRecordingById(id: string): RecordingItem | null {
    const row = this.db
      .prepare('SELECT * FROM recordings WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;

    if (!row) return null;
    return {
      id: String(row.id),
      lessonId: String(row.lesson_id),
      lessonTitle: String(row.lesson_title),
      filename: String(row.filename),
      mimeType: String(row.mime_type),
      durationSec: Number(row.duration_sec),
      sizeBytes: Number(row.size_bytes),
      bpm: Number(row.bpm),
      accuracy: row.accuracy === null ? null : Number(row.accuracy),
      avgClarity: row.avg_clarity === null ? null : Number(row.avg_clarity),
      notes: String(row.notes ?? ''),
      createdAt: String(row.created_at),
      audioUrl: `/api/recordings/${String(row.id)}/audio`,
    };
  }

  deleteRecording(id: string): RecordingItem | null {
    const existing = this.getRecordingById(id);
    if (!existing) return null;
    this.db.prepare('DELETE FROM recordings WHERE id = ?').run(id);
    return existing;
  }

  // ---- Custom Songs / Exercises ----
  listCustomSongs(): Lesson[] {
    const rows = this.db
      .prepare('SELECT * FROM custom_songs ORDER BY created_at DESC')
      .all() as Record<string, unknown>[];

    return rows.map((row) => ({
      id: String(row.id),
      title: String(row.title),
      subtitle: String(row.subtitle),
      category: (String(row.category) || 'custom') as Lesson['category'],
      difficulty: (String(row.difficulty) || 'beginner') as Lesson['difficulty'],
      bpm: Number(row.bpm),
      description: String(row.description),
      tips: safeJsonParse<string[]>(String(row.tips_json), []),
      steps: safeJsonParse<Lesson['steps']>(String(row.steps_json), []),
      isCustom: true,
      createdAt: String(row.created_at),
    }));
  }

  createCustomSong(song: Omit<Lesson, 'id' | 'isCustom' | 'createdAt'>): Lesson {
    const id = `custom-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO custom_songs (
          id, title, subtitle, category, difficulty, bpm,
          description, tips_json, steps_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        String(song.title).trim(),
        String(song.subtitle ?? '').trim(),
        song.category || 'custom',
        song.difficulty || 'beginner',
        Math.max(30, Math.min(220, Math.round(song.bpm || 72))),
        String(song.description ?? '').trim(),
        JSON.stringify(song.tips || []),
        JSON.stringify(song.steps || []),
        createdAt
      );

    return {
      ...song,
      subtitle: String(song.subtitle ?? '').trim(),
      description: String(song.description ?? '').trim(),
      tips: song.tips || [],
      id,
      isCustom: true,
      createdAt,
    };
  }

  deleteCustomSong(id: string): boolean {
    const res = this.db.prepare('DELETE FROM custom_songs WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  // ---- Admin Auth & Sessions ----
  getAdminAuth(): { username: string; passwordHash: string; salt: string } | null {
    const row = this.db
      .prepare('SELECT username, password_hash, salt FROM admin_auth WHERE id = 1')
      .get() as { username: string; password_hash: string; salt: string } | undefined;
    if (!row) return null;
    return {
      username: row.username,
      passwordHash: row.password_hash,
      salt: row.salt,
    };
  }

  setAdminAuth(username: string, passwordHash: string, salt: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO admin_auth (id, username, password_hash, salt, updated_at)
         VALUES (1, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           username = excluded.username,
           password_hash = excluded.password_hash,
           salt = excluded.salt,
           updated_at = excluded.updated_at`
      )
      .run(username.trim() || 'admin', passwordHash, salt, now);
  }

  resetAdminAuth(): void {
    this.db.prepare('DELETE FROM admin_auth').run();
    this.db.prepare('DELETE FROM auth_sessions').run();
  }

  createAuthSession(tokenHash: string, username: string, ttlDays = 30): void {
    const now = new Date();
    const expires = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);
    // Prune expired sessions opportunistically
    this.db
      .prepare('DELETE FROM auth_sessions WHERE expires_at <= ?')
      .run(now.toISOString());
    this.db
      .prepare(
        `INSERT INTO auth_sessions (token_hash, username, expires_at, created_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(tokenHash, username, expires.toISOString(), now.toISOString());
  }

  getAuthSession(tokenHash: string): { username: string } | null {
    const now = new Date().toISOString();
    const row = this.db
      .prepare(
        'SELECT username FROM auth_sessions WHERE token_hash = ? AND expires_at > ?'
      )
      .get(tokenHash, now) as { username: string } | undefined;
    return row ? { username: row.username } : null;
  }

  deleteAuthSession(tokenHash: string): void {
    this.db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
  }

  deleteAllAuthSessions(): void {
    this.db.prepare('DELETE FROM auth_sessions').run();
  }

  // ---- AI / LLM Configuration ----
  getAiConfig(): StoredAiConfig {
    const row = this.db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('ai_config') as { value: string } | undefined;
    if (!row) return { ...DEFAULT_AI_CONFIG };
    try {
      const parsed = JSON.parse(row.value) as Partial<StoredAiConfig>;
      return { ...DEFAULT_AI_CONFIG, ...parsed };
    } catch {
      return { ...DEFAULT_AI_CONFIG };
    }
  }

  saveAiConfig(patch: Partial<StoredAiConfig>): StoredAiConfig {
    const current = this.getAiConfig();
    const merged: StoredAiConfig = {
      ...current,
      ...patch,
      apiKey: patch.apiKey !== undefined ? patch.apiKey : current.apiKey,
    };
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run('ai_config', JSON.stringify(merged), now);
    return merged;
  }

  // ---- Guitarist Practice Diary ----
  listDiaryEntries(limit = 60): DiaryEntry[] {
    const rows = this.db
      .prepare(
        `SELECT id, mood, text, lesson_title, created_at
         FROM diary_entries
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(limit) as {
      id: string;
      mood: string;
      text: string;
      lesson_title: string;
      created_at: string;
    }[];

    return rows.map((r) => ({
      id: r.id,
      mood: (r.mood === 'great' || r.mood === 'tired' ? r.mood : 'good') as DiaryMood,
      text: r.text,
      lessonTitle: r.lesson_title,
      createdAt: r.created_at,
    }));
  }

  createDiaryEntry(input: {
    mood: DiaryMood;
    text: string;
    lessonTitle: string;
  }): DiaryEntry {
    const id = `diary-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO diary_entries (id, mood, text, lesson_title, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(id, input.mood, input.text, input.lessonTitle, createdAt);
    return {
      id,
      mood: input.mood,
      text: input.text,
      lessonTitle: input.lessonTitle,
      createdAt,
    };
  }

  deleteDiaryEntry(id: string): boolean {
    const res = this.db.prepare('DELETE FROM diary_entries WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  // ---- Karaoke Chord Songs (Lyrics + Chords) ----
  listChordSongs(): ChordSong[] {
    const rows = this.db
      .prepare(
        `SELECT id, title, artist, bpm, capo, strumming_pattern, content, created_at
         FROM chord_songs
         ORDER BY created_at DESC`
      )
      .all() as {
      id: string;
      title: string;
      artist: string;
      bpm: number;
      capo: number;
      strumming_pattern: string;
      content: string;
      created_at: string;
    }[];

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      artist: r.artist,
      bpm: r.bpm,
      capo: r.capo,
      strummingPattern: r.strumming_pattern,
      content: r.content,
      isBuiltin: false,
      createdAt: r.created_at,
    }));
  }

  createChordSong(input: {
    title: string;
    artist: string;
    bpm: number;
    capo: number;
    strummingPattern: string;
    content: string;
  }): ChordSong {
    const id = `ksong-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO chord_songs (id, title, artist, bpm, capo, strumming_pattern, content, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.title,
        input.artist,
        input.bpm,
        input.capo,
        input.strummingPattern,
        input.content,
        createdAt
      );
    return {
      id,
      ...input,
      isBuiltin: false,
      createdAt,
    };
  }

  deleteChordSong(id: string): boolean {
    const res = this.db.prepare('DELETE FROM chord_songs WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
