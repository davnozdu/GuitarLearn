import type { FastifyInstance } from 'fastify';
import type { GuitarDb } from '../db.js';
import type { Lesson } from '../../../shared/types.js';

export async function registerSongRoutes(
  app: FastifyInstance,
  db: GuitarDb
): Promise<void> {
  app.get('/api/songs', async () => {
    return db.listCustomSongs();
  });

  app.post<{ Body: Omit<Lesson, 'id' | 'isCustom' | 'createdAt'> }>(
    '/api/songs',
    async (req, reply) => {
      const body = req.body;
      if (!body || !body.title?.trim() || !Array.isArray(body.steps) || body.steps.length === 0) {
        return reply
          .code(400)
          .send({ error: 'title and at least one step are required' });
      }
      const created = db.createCustomSong(body);
      return reply.code(201).send(created);
    }
  );

  app.delete<{ Params: { id: string } }>('/api/songs/:id', async (req, reply) => {
    const ok = db.deleteCustomSong(req.params.id);
    if (!ok) {
      return reply.code(404).send({ error: 'Song not found' });
    }
    return { ok: true };
  });
}
