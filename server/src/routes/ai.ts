import type { FastifyInstance } from 'fastify';
import type { GuitarDb, StoredAiConfig } from '../db.js';
import type {
  AiAnalysisResponse,
  AiConfigPublic,
  AiConfigUpdatePayload,
  DifficultyLevel,
  Lesson,
  NoteAttemptStat,
  NoteStep,
} from '../../../shared/types.js';

function maskApiKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '••••';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

function toPublicAiConfig(cfg: StoredAiConfig): AiConfigPublic {
  return {
    enabled: cfg.enabled,
    provider: cfg.provider,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    hasApiKey: cfg.apiKey.length > 0,
    apiKeyPreview: maskApiKey(cfg.apiKey),
    temperature: cfg.temperature,
  };
}

function normalizeEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

function normalizeModelsEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed.replace(/\/chat\/completions$/, '/models');
  }
  if (trimmed.endsWith('/models')) return trimmed;
  return `${trimmed}/models`;
}

async function fetchAvailableModels(
  baseUrl: string,
  apiKey: string
): Promise<string[]> {
  if (!baseUrl.trim()) {
    throw new Error('Укажите Base URL для загрузки списка моделей.');
  }

  const headers: Record<string, string> = {};
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    // 1. Standard OpenAI-compatible GET /v1/models (works for Ollama Cloud, Ollama local, DeepSeek, OpenAI, OpenRouter)
    const modelsUrl = normalizeModelsEndpoint(baseUrl);
    const res = await fetch(modelsUrl, { headers, signal: controller.signal });
    if (res.ok) {
      const data = (await res.json()) as {
        data?: { id?: string }[];
        models?: { name?: string; model?: string; id?: string }[];
      };
      const ids = [
        ...(data.data ?? []).map((m) => m.id || ''),
        ...(data.models ?? []).map((m) => m.name || m.model || m.id || ''),
      ].filter(Boolean);
      if (ids.length > 0) {
        return Array.from(new Set(ids)).sort((a, b) => a.localeCompare(b));
      }
    }

    // 2. Fallback: native Ollama GET /api/tags
    const parsedOrigin = new URL(baseUrl).origin;
    const tagsRes = await fetch(`${parsedOrigin}/api/tags`, {
      headers,
      signal: controller.signal,
    });
    if (tagsRes.ok) {
      const data = (await tagsRes.json()) as {
        models?: { name?: string; model?: string }[];
      };
      const ids = (data.models ?? [])
        .map((m) => m.name || m.model || '')
        .filter(Boolean);
      if (ids.length > 0) {
        return Array.from(new Set(ids)).sort((a, b) => a.localeCompare(b));
      }
    }

    throw new Error(
      `Не удалось загрузить модели (HTTP ${res.status}). Проверьте Base URL и API-ключ.`
    );
  } finally {
    clearTimeout(timer);
  }
}

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

type ChatMessageContent =
  | string
  | (
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string } }
    )[];

async function callChatCompletion(
  cfg: StoredAiConfig,
  messages: { role: 'system' | 'user'; content: ChatMessageContent }[],
  options?: { jsonMode?: boolean; maxTokens?: number }
): Promise<string> {
  if (!cfg.baseUrl?.trim() || !cfg.model?.trim()) {
    throw new Error('Не указан адрес API (Base URL) или имя модели.');
  }

  const url = normalizeEndpoint(cfg.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (cfg.apiKey?.trim()) {
    headers.Authorization = `Bearer ${cfg.apiKey.trim()}`;
  }

  const body: Record<string, unknown> = {
    model: cfg.model.trim(),
    messages,
    temperature: cfg.temperature ?? 0.5,
    max_tokens: options?.maxTokens ?? 1500,
    stream: false,
  };
  if (options?.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      // Some Ollama/OpenAI-compatible models reject response_format: json_object — retry once without it
      if (options?.jsonMode && res.status === 400) {
        delete body.response_format;
        const retry = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (retry.ok) {
          const retryData = (await retry.json()) as {
            choices?: { message?: { content?: string } }[];
          };
          return retryData.choices?.[0]?.message?.content?.trim() || '';
        }
      }
      throw new Error(`LLM API вернул HTTP ${res.status}: ${errText.slice(0, 260)}`);
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      message?: { content?: string };
    };
    const content =
      data.choices?.[0]?.message?.content ?? data.message?.content ?? '';
    if (!content.trim()) {
      throw new Error('Модель вернула пустой ответ.');
    }
    return content.trim();
  } finally {
    clearTimeout(timer);
  }
}

function extractJsonObject<T>(raw: string): T {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const slice =
    firstBrace >= 0 && lastBrace > firstBrace
      ? cleaned.slice(firstBrace, lastBrace + 1)
      : cleaned;
  return JSON.parse(slice) as T;
}

const GUITAR_LABELS: Record<string, string> = {
  classical: 'Классическая гитара (нейлон, строй E-A-D-G-B-e)',
  acoustic: 'Акустическая гитара (металл, строй E-A-D-G-B-e)',
  guitalele: 'Гиталеле (нейлон, компактный гриф, строй A-D-G-C-E-A, +5 полутонов)',
  electric: 'Электрогитара (USB/кабель, медиатор, строй E-A-D-G-B-e)',
};

export async function registerAiRoutes(
  app: FastifyInstance,
  db: GuitarDb
): Promise<void> {
  app.get('/api/ai/config', async () => {
    return toPublicAiConfig(db.getAiConfig());
  });

  app.put<{ Body: AiConfigUpdatePayload }>('/api/ai/config', async (req) => {
    const body = req.body ?? {};
    const saved = db.saveAiConfig({
      ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
      ...(body.provider !== undefined ? { provider: body.provider } : {}),
      ...(body.baseUrl !== undefined ? { baseUrl: body.baseUrl.trim() } : {}),
      ...(body.model !== undefined ? { model: body.model.trim() } : {}),
      ...(body.apiKey !== undefined ? { apiKey: body.apiKey.trim() } : {}),
      ...(body.temperature !== undefined
        ? { temperature: Math.max(0, Math.min(1.2, Number.isFinite(Number(body.temperature)) ? Number(body.temperature) : 0.5)) }
        : {}),
    });
    return toPublicAiConfig(saved);
  });

  // Live model discovery from OpenAI / Ollama / DeepSeek endpoint
  app.post<{ Body: { baseUrl?: string; apiKey?: string } }>(
    '/api/ai/models',
    async (req, reply) => {
      const saved = db.getAiConfig();
      const baseUrl = req.body?.baseUrl?.trim() || saved.baseUrl;
      // Сохранённый ключ отправляем только тому сервису, для которого его ввели
      const apiKey =
        req.body?.apiKey?.trim() || (sameOrigin(baseUrl, saved.baseUrl) ? saved.apiKey : '');
      try {
        const models = await fetchAvailableModels(baseUrl, apiKey);
        return { models };
      } catch (err) {
        return reply.code(400).send({
          error:
            err instanceof Error
              ? err.message
              : 'Не удалось получить список моделей.',
        });
      }
    }
  );

  // Test LLM connectivity
  app.post('/api/ai/test', async (_req, reply) => {
    const cfg = db.getAiConfig();
    const start = Date.now();
    try {
      const replyText = await callChatCompletion(
        cfg,
        [
          {
            role: 'system',
            content: 'Ты гитарный наставник. Ответь коротко одной фразой на русском.',
          },
          { role: 'user', content: 'Проверка связи. Готов помогать с обучением гитаре?' },
        ],
        { maxTokens: 80 }
      );
      return {
        ok: true,
        latencyMs: Date.now() - start,
        model: cfg.model,
        reply: replyText,
      };
    } catch (err) {
      return reply.code(400).send({
        ok: false,
        error: err instanceof Error ? err.message : 'Ошибка подключения к LLM',
      });
    }
  });

  // Analyze overall progress stats OR a specific finished practice session
  app.post<{
    Body: {
      scope?: 'progress' | 'session';
      session?: {
        lessonTitle: string;
        bpm: number;
        accuracy: number;
        avgClarity: number;
        avgCentsOff: number;
        durationSec: number;
        problemNotes: NoteAttemptStat[];
      };
    };
  }>('/api/ai/analyze', async (req, reply) => {
    const cfg = db.getAiConfig();
    if (!cfg.enabled) {
      return reply.code(400).send({
        error: 'ИИ-наставник выключен. Включите и настройте его в разделе «Настройки → ИИ-наставник».',
      });
    }

    const userSettings = db.getSettings();
    const stats = db.getProgressStats();
    const guitarDesc = GUITAR_LABELS[userSettings.guitarType] || userSettings.guitarType;
    const scope = req.body?.scope || 'progress';

    const telemetry =
      scope === 'session' && req.body?.session
        ? {
            type: 'single_session',
            instrument: guitarDesc,
            leftHanded: userSettings.leftHanded,
            session: req.body.session,
            overallAverageAccuracy: stats.averageAccuracy,
            streakDays: stats.streakDays,
          }
        : {
            type: 'overall_progress',
            instrument: guitarDesc,
            leftHanded: userSettings.leftHanded,
            totalSessions: stats.totalSessions,
            totalPracticeMinutes: stats.totalPracticeMinutes,
            streakDays: stats.streakDays,
            averageAccuracy: stats.averageAccuracy,
            completedLessonsCount: stats.completedLessonIds.length,
            bestBpmByLesson: stats.bestBpmByLesson,
            topProblemNotes: stats.topProblemNotes,
            recentSessions: stats.recentSessions.slice(0, 8).map((s) => ({
              title: s.lessonTitle,
              bpm: s.bpm,
              accuracy: s.accuracy,
              clarityPct: Math.round(s.avgClarity * 100),
              centsOff: s.avgCentsOff,
              date: s.createdAt.slice(0, 10),
            })),
          };

    try {
      const raw = await callChatCompletion(
        cfg,
        [
          {
            role: 'system',
            content:
              'Ты опытный, доброжелательный преподаватель игры на гитаре для начинающих. ' +
              'Проанализируй статистику ученика и верни строго JSON-объект на русском языке формата: ' +
              '{"summary": "короткий вывод 2-3 предложения", "strengths": ["сильная сторона 1", ...], "focusAreas": ["над чем работать с конкретикой по струнам/ладам/чистоте", ...], "nextSteps": ["конкретный шаг на следующую тренировку 1", ...]}. ' +
              'Не пиши лишний текст вне JSON. Учитывай тип инструмента ученика (классика/гиталеле/электро).',
          },
          {
            role: 'user',
            content: `Вот статистика моей игры:\n${JSON.stringify(telemetry, null, 2)}`,
          },
        ],
        { jsonMode: true, maxTokens: 900 }
      );

      let parsed: Partial<AiAnalysisResponse>;
      try {
        parsed = extractJsonObject<Partial<AiAnalysisResponse>>(raw);
      } catch {
        parsed = {
          summary: raw,
          strengths: [],
          focusAreas: [],
          nextSteps: [],
        };
      }

      const response: AiAnalysisResponse = {
        summary: parsed.summary || 'Анализ готов.',
        strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(String) : [],
        focusAreas: Array.isArray(parsed.focusAreas) ? parsed.focusAreas.map(String) : [],
        nextSteps: Array.isArray(parsed.nextSteps) ? parsed.nextSteps.map(String) : [],
        modelUsed: cfg.model,
      };
      return response;
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Ошибка запроса к ИИ-наставнику',
      });
    }
  });

  // Generate a custom playable guitar song / exercise via LLM and save it to SQLite
  app.post<{
    Body: {
      prompt: string;
      difficulty?: DifficultyLevel;
      noteCount?: number;
      focusProblemNotes?: boolean;
    };
  }>('/api/ai/generate-song', async (req, reply) => {
    const cfg = db.getAiConfig();
    if (!cfg.enabled) {
      return reply.code(400).send({
        error: 'ИИ-наставник выключен. Включите и настройте его в разделе «Настройки → ИИ-наставник».',
      });
    }

    const userPrompt = (req.body?.prompt || '').trim();
    if (!userPrompt) {
      return reply.code(400).send({ error: 'Опишите, какую песню или упражнение создать.' });
    }

    const difficulty: DifficultyLevel = req.body?.difficulty || 'beginner';
    const noteCount = Math.max(8, Math.min(32, Math.round(req.body?.noteCount || 16)));
    const userSettings = db.getSettings();
    const stats = db.getProgressStats();
    const guitarDesc = GUITAR_LABELS[userSettings.guitarType] || userSettings.guitarType;
    const maxFret = userSettings.guitarType === 'electric' ? 12 : difficulty === 'beginner' ? 4 : 7;

    const problemHint =
      req.body?.focusProblemNotes && stats.topProblemNotes.length > 0
        ? `Обязательно включи тренировку проблемных нот ученика: ${stats.topProblemNotes
            .slice(0, 4)
            .map((p) => `струна ${p.string} лад ${p.fret} (${p.noteName})`)
            .join(', ')}.`
        : '';

    try {
      const raw = await callChatCompletion(
        cfg,
        [
          {
            role: 'system',
            content:
              'Ты гитарный композитор и педагог. Создавай музыкальные, мелодичные, удобные для игры упражнения и простые песенки на 6-струнной гитаре. ' +
              'Струны нумеруются от 1 (самая тонкая, высокая) до 6 (самая толстая, басовая). Лады: 0 (открытая) до ' +
              `${maxFret}. Пальцы: 0 для открытой струны, 1-4 для зажатых ладов. ` +
              'Верни СТРОГО валидный JSON-объект на русском языке формата: ' +
              '{"title":"Название","subtitle":"Короткое описание","bpm":76,"description":"Как играть и зачем","tips":["Совет 1","Совет 2"],"steps":[{"string":1,"fret":0,"finger":0},{"string":1,"fret":3,"finger":3}]}. ' +
              'Не добавляй никакого текста кроме JSON.',
          },
          {
            role: 'user',
            content:
              `Инструмент: ${guitarDesc}.\n` +
              `Уровень: ${difficulty}.\n` +
              `Количество нот: около ${noteCount}.\n` +
              `${problemHint}\n` +
              `Запрос ученика: ${userPrompt}`,
          },
        ],
        { jsonMode: true, maxTokens: 1200 }
      );

      const parsed = extractJsonObject<{
        title?: string;
        subtitle?: string;
        bpm?: number;
        description?: string;
        tips?: string[];
        steps?: { string?: number; fret?: number; finger?: number; label?: string }[];
      }>(raw);

      if (!Array.isArray(parsed.steps) || parsed.steps.length < 4) {
        throw new Error('Модель не вернула корректный список нот (steps). Попробуйте ещё раз.');
      }

      const sanitizedSteps: NoteStep[] = parsed.steps
        .slice(0, 48)
        .map((st) => {
          const strNum = Math.max(1, Math.min(6, Math.round(Number(st.string) || 1))) as
            | 1
            | 2
            | 3
            | 4
            | 5
            | 6;
          const fret = Math.max(0, Math.min(15, Math.round(Number(st.fret) || 0)));
          const finger = (
            fret === 0
              ? 0
              : Math.max(1, Math.min(4, Math.round(Number(st.finger) || Math.min(4, fret))))
          ) as 0 | 1 | 2 | 3 | 4;
          return {
            string: strNum,
            fret,
            finger,
            ...(st.label ? { label: String(st.label).slice(0, 24) } : {}),
          };
        });

      const created: Lesson = db.createCustomSong({
        title: `✨ ${String(parsed.title || 'ИИ-упражнение').trim().slice(0, 70)}`,
        subtitle: String(
          parsed.subtitle || `Создано ИИ (${cfg.model}) • ${sanitizedSteps.length} нот`
        ).slice(0, 120),
        category: 'custom',
        difficulty,
        bpm: Math.max(45, Math.min(150, Math.round(Number(parsed.bpm) || 74))),
        description: String(
          parsed.description || `Сгенерировано по запросу: «${userPrompt}»`
        ).slice(0, 500),
        tips: Array.isArray(parsed.tips)
          ? parsed.tips.slice(0, 4).map((t) => String(t))
          : [],
        steps: sanitizedSteps,
      });

      return reply.code(201).send(created);
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Ошибка генерации песни через ИИ',
      });
    }
  });

  // Multimodal Vision Posture Snapshot Analysis (optional deep coach review via user's Vision LLM)
  app.post<{
    Body: {
      imageDataUrl?: string;
      metricsSummary?: string;
    };
  }>('/api/ai/analyze-posture', { bodyLimit: 8 * 1024 * 1024 }, async (req, reply) => {
    const cfg = db.getAiConfig();
    if (!cfg.enabled) {
      return reply.code(400).send({
        error:
          'ИИ-наставник выключен. Включите его в «Настройках» (для фото нужна Vision-модель, например qwen2.5vl / gemma3 / gpt-4o-mini).',
      });
    }

    const imageDataUrl = req.body?.imageDataUrl ?? '';
    if (!imageDataUrl.startsWith('data:image/')) {
      return reply.code(400).send({ error: 'Нужен кадр с камеры (imageDataUrl).' });
    }

    const settings = db.getSettings();
    const metricsSummary = (req.body?.metricsSummary ?? '').slice(0, 600);

    try {
      const raw = await callChatCompletion(
        cfg,
        [
          {
            role: 'system',
            content:
              'Ты добрый опытный преподаватель гитары для начинающих. Оцени фото ученика с гитарой. Пиши строго по-русски и верни ТОЛЬКО JSON: { "summary": "2-3 предложения общей оценки посадки и рук", "strengths": ["что уже хорошо"], "focusAreas": ["1-3 конкретных совета как сгруппировать кисть/пальцы/посадку"], "nextSteps": ["1-2 простых шага прямо сейчас"] }.',
          },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `Инструмент: ${settings.guitarType}, левша: ${settings.leftHanded ? 'да' : 'нет'}.\nЛокальные замеры скелета рук: ${metricsSummary || 'нет'}.\nПодскажи, правильно ли стоят руки, запястье, большой палец и посадка, и как лучше сгруппировать пальцы.`,
              },
              {
                type: 'image_url',
                image_url: { url: imageDataUrl },
              },
            ],
          },
        ],
        { jsonMode: true, maxTokens: 650 }
      );

      const parsed = extractJsonObject<{
        summary?: string;
        strengths?: string[];
        focusAreas?: string[];
        nextSteps?: string[];
      }>(raw);

      const result: AiAnalysisResponse = {
        summary: parsed.summary || 'Кадр проанализирован.',
        strengths: Array.isArray(parsed.strengths) ? parsed.strengths.slice(0, 4) : [],
        focusAreas: Array.isArray(parsed.focusAreas) ? parsed.focusAreas.slice(0, 4) : [],
        nextSteps: Array.isArray(parsed.nextSteps) ? parsed.nextSteps.slice(0, 3) : [],
        modelUsed: cfg.model,
      };
      return result;
    } catch (err) {
      return reply.code(502).send({
        error:
          err instanceof Error
            ? `Ошибка Vision-анализа (${cfg.model} должна поддерживать изображения): ${err.message}`
            : 'Ошибка Vision-анализа кадра',
      });
    }
  });
}
