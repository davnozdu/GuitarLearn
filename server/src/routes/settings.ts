import type { FastifyInstance } from 'fastify';
import type { GuitarDb } from '../db.js';
import type { UserSettings } from '../../../shared/types.js';

export async function registerSettingsRoutes(
  app: FastifyInstance,
  db: GuitarDb
): Promise<void> {
  app.get('/api/settings', async () => {
    return db.getSettings();
  });

  app.put<{ Body: Partial<UserSettings> }>('/api/settings', async (req) => {
    const body = req.body ?? {};
    return db.saveSettings(body);
  });
}
