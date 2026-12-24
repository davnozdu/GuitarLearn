import type { FastifyInstance } from 'fastify';
import type { GuitarDb } from '../db.js';
import type { Lesson } from '../../../shared/types.js';
import { parseGuitarProBytes } from '../gpImporter.js';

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

  // Import Guitar Pro (.gp3, .gp4, .gp5, .gpx, .gp, .xml, .tex)
  app.post('/api/songs/import-gp', async (req, reply) => {
    const filePart = await req.file();
    if (!filePart) {
      return reply.code(400).send({ error: 'Guitar Pro file is required' });
    }

    const buffer = await filePart.toBuffer();
    try {
      const parsed = parseGuitarProBytes(new Uint8Array(buffer), filePart.filename);
      if (parsed.tracks.length === 0) {
        return reply
          .code(422)
          .send({ error: 'В файле не найдено гитарных дорожек с нотами.' });
      }
      return parsed;
    } catch (err) {
      return reply.code(422).send({
        error:
          err instanceof Error
            ? `Не удалось разобрать файл Guitar Pro: ${err.message}`
            : 'Не удалось разобрать файл Guitar Pro.',
      });
    }
  });

  app.delete<{ Params: { id: string } }>('/api/songs/:id', async (req, reply) => {
    const ok = db.deleteCustomSong(req.params.id);
    if (!ok) {
      return reply.code(404).send({ error: 'Song not found' });
    }
    return { ok: true };
  });
}
