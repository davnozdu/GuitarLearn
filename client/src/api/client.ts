import type {
  AiAnalysisResponse,
  AiConfigPublic,
  AiConfigUpdatePayload,
  AuthStatus,
  ChordSong,
  CreateSessionPayload,
  DiaryEntry,
  DiaryMood,
  DifficultyLevel,
  GuitarProParseResult,
  Lesson,
  NoteAttemptStat,
  NoteStep,
  PracticeSession,
  ProgressStats,
  RecordingItem,
  ServerInfo,
  UserSettings,
} from '../../../shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) msg = data.error;
    } catch {
      const text = await res.text().catch(() => '');
      if (text) msg = text;
    }
    throw new Error(msg || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  // Auth
  getAuthStatus: () => requestJson<AuthStatus>('/api/auth/status'),
  setupAdmin: (username: string, password: string) =>
    requestJson<AuthStatus>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  login: (username: string, password: string) =>
    requestJson<AuthStatus>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),
  changePassword: (currentPassword: string, newPassword: string) =>
    requestJson<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  // App data
  getServerInfo: () => requestJson<ServerInfo>('/api/server-info'),
  getSettings: () => requestJson<UserSettings>('/api/settings'),
  saveSettings: (patch: Partial<UserSettings>) =>
    requestJson<UserSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  createSession: (payload: CreateSessionPayload) =>
    requestJson<PracticeSession>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getStats: () => requestJson<ProgressStats>(`/api/stats?tz=${new Date().getTimezoneOffset()}`),
  listRecordings: () => requestJson<RecordingItem[]>('/api/recordings'),
  uploadRecording: async (params: {
    blob: Blob;
    lessonId: string;
    lessonTitle: string;
    durationSec: number;
    bpm: number;
    accuracy?: number | null;
    avgClarity?: number | null;
    notes?: string;
  }): Promise<RecordingItem> => {
    const form = new FormData();
    const ext = params.blob.type.includes('mp4') ? 'm4a' : 'webm';
    form.append('file', params.blob, `take.${ext}`);
    form.append('lessonId', params.lessonId);
    form.append('lessonTitle', params.lessonTitle);
    form.append('durationSec', String(params.durationSec));
    form.append('bpm', String(params.bpm));
    if (params.accuracy !== undefined && params.accuracy !== null) {
      form.append('accuracy', String(params.accuracy));
    }
    if (params.avgClarity !== undefined && params.avgClarity !== null) {
      form.append('avgClarity', String(params.avgClarity));
    }
    if (params.notes) {
      form.append('notes', params.notes);
    }
    return requestJson<RecordingItem>('/api/recordings', {
      method: 'POST',
      body: form,
    });
  },
  deleteRecording: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/recordings/${id}`, { method: 'DELETE' }),
  listCustomSongs: () => requestJson<Lesson[]>('/api/songs'),
  createCustomSong: (song: Omit<Lesson, 'id' | 'isCustom' | 'createdAt'>) =>
    requestJson<Lesson>('/api/songs', {
      method: 'POST',
      body: JSON.stringify(song),
    }),
  importGuitarPro: async (file: File): Promise<GuitarProParseResult> => {
    const form = new FormData();
    form.append('file', file, file.name);
    return requestJson<GuitarProParseResult>('/api/songs/import-gp', {
      method: 'POST',
      body: form,
    });
  },
  importMidi: async (file: File): Promise<GuitarProParseResult> => {
    const form = new FormData();
    form.append('file', file, file.name);
    return requestJson<GuitarProParseResult>('/api/songs/import-midi', {
      method: 'POST',
      body: form,
    });
  },
  convertTextNotes: (text: string) =>
    requestJson<{ steps: NoteStep[]; parsedNotes: string[] }>(
      '/api/songs/convert-notes',
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      }
    ),
  exportMidiBlob: async (payload: {
    title: string;
    bpm: number;
    steps: NoteStep[];
  }): Promise<Blob> => {
    const res = await fetch('/api/songs/export-midi', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error('Не удалось экспортировать MIDI');
    }
    return res.blob();
  },
  deleteCustomSong: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/songs/${id}`, { method: 'DELETE' }),

  // Guitarist Practice Diary
  listDiary: () => requestJson<DiaryEntry[]>('/api/diary'),
  createDiaryEntry: (payload: {
    mood: DiaryMood;
    text: string;
    lessonTitle?: string;
  }) =>
    requestJson<DiaryEntry>('/api/diary', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteDiaryEntry: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/diary/${id}`, { method: 'DELETE' }),

  // Karaoke Chord Songs (lyrics + chords)
  listChordSongs: () => requestJson<ChordSong[]>('/api/chord-songs'),
  createChordSong: (payload: {
    title: string;
    artist?: string;
    bpm?: number;
    capo?: number;
    strummingPattern?: string;
    content: string;
  }) =>
    requestJson<ChordSong>('/api/chord-songs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteChordSong: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/chord-songs/${id}`, { method: 'DELETE' }),

  // AI Coach & Song Generator (OpenAI-compatible / Ollama / DeepSeek)
  getAiConfig: () => requestJson<AiConfigPublic>('/api/ai/config'),
  saveAiConfig: (patch: AiConfigUpdatePayload) =>
    requestJson<AiConfigPublic>('/api/ai/config', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  fetchAiModels: (override?: { baseUrl?: string; apiKey?: string }) =>
    requestJson<{ models: string[] }>('/api/ai/models', {
      method: 'POST',
      body: JSON.stringify(override ?? {}),
    }),
  testAiConnection: () =>
    requestJson<{ ok: boolean; latencyMs: number; model: string; reply: string }>(
      '/api/ai/test',
      { method: 'POST' }
    ),
  analyzeWithAi: (payload: {
    scope: 'progress' | 'session';
    session?: {
      lessonTitle: string;
      bpm: number;
      accuracy: number;
      avgClarity: number;
      avgCentsOff: number;
      durationSec: number;
      problemNotes: NoteAttemptStat[];
    };
  }) =>
    requestJson<AiAnalysisResponse>('/api/ai/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateAiSong: (payload: {
    prompt: string;
    difficulty?: DifficultyLevel;
    noteCount?: number;
    focusProblemNotes?: boolean;
  }) =>
    requestJson<Lesson>('/api/ai/generate-song', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  analyzePostureSnapshot: (payload: {
    imageDataUrl: string;
    metricsSummary: string;
  }) =>
    requestJson<AiAnalysisResponse>('/api/ai/analyze-posture', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
