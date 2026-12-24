import type { FastifyInstance } from 'fastify';
import type { GuitarDb } from '../db.js';

export async function registerChordSongRoutes(
  app: FastifyInstance,
  db: GuitarDb
): Promise<void> {
  app.get('/api/chord-songs', async () => {
    return db.listChordSongs();
  });

  app.post<{
    Body: {
      title?: string;
      artist?: string;
      bpm?: number;
      capo?: number;
      strummingPattern?: string;
      content?: string;
    };
  }>('/api/chord-songs', async (req, reply) => {
    const b = req.body ?? {};
    const title = (b.title ?? '').trim();
    const content = (b.content ?? '').trim();
    if (!title || !content) {
      return reply
        .code(400)
        .send({ error: 'Укажите название песни и текст с аккордами.' });
    }
    const created = db.createChordSong({
      title: title.slice(0, 120),
      artist: (b.artist ?? '').trim().slice(0, 100),
      bpm: Math.max(40, Math.min(180, Math.round(b.bpm ?? 84))),
      capo: Math.max(0, Math.min(7, Math.round(b.capo ?? 0))),
      strummingPattern: (b.strummingPattern ?? 'Шестёрка (↓ ↓ ↑ ↑ ↓ ↑)').slice(0, 80),
      content: content.slice(0, 20_000),
    });
    return reply.code(201).send(created);
  });

  app.delete<{ Params: { id: string } }>(
    '/api/chord-songs/:id',
    async (req, reply) => {
      const ok = db.deleteChordSong(req.params.id);
      if (!ok) {
        return reply.code(404).send({ error: 'Песня не найдена' });
      }
      return { ok: true };
    }
  );
}
