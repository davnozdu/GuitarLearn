import type { FastifyInstance } from 'fastify';
import type { GuitarDb } from '../db.js';
import type { CreateSessionPayload } from '../../../shared/types.js';

export async function registerSessionRoutes(
  app: FastifyInstance,
  db: GuitarDb
): Promise<void> {
  app.get('/api/sessions', async () => {
    return db.listSessions(50);
  });

  app.post<{ Body: CreateSessionPayload }>('/api/sessions', async (req, reply) => {
    const body = req.body;
    if (!body || !body.lessonId || !body.lessonTitle) {
      return reply.code(400).send({ error: 'lessonId and lessonTitle are required' });
    }
    const created = db.createSession(body);
    return reply.code(201).send(created);
  });

  app.get<{ Querystring: { tz?: string } }>('/api/stats', async (req) => {
    const tz = Number(req.query.tz);
    return db.getProgressStats(Number.isFinite(tz) && Math.abs(tz) <= 14 * 60 ? tz : 0);
  });
}
