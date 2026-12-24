import type { FastifyInstance } from 'fastify';
import type { GuitarDb } from '../db.js';
import type { DiaryMood } from '../../../shared/types.js';

export async function registerDiaryRoutes(
  app: FastifyInstance,
  db: GuitarDb
): Promise<void> {
  app.get('/api/diary', async () => {
    return db.listDiaryEntries();
  });

  app.post<{
    Body: { mood?: DiaryMood; text?: string; lessonTitle?: string };
  }>('/api/diary', async (req, reply) => {
    const body = req.body ?? {};
    const mood: DiaryMood =
      body.mood === 'great' || body.mood === 'tired' ? body.mood : 'good';
    const text = (body.text ?? '').trim();
    if (!text) {
      return reply.code(400).send({ error: 'Текст заметки не может быть пустым.' });
    }
    const entry = db.createDiaryEntry({
      mood,
      text: text.slice(0, 600),
      lessonTitle: (body.lessonTitle ?? '').trim().slice(0, 120),
    });
    return reply.code(201).send(entry);
  });

  app.delete<{ Params: { id: string } }>('/api/diary/:id', async (req, reply) => {
    const ok = db.deleteDiaryEntry(req.params.id);
    if (!ok) {
      return reply.code(404).send({ error: 'Запись не найдена' });
    }
    return { ok: true };
  });
}
