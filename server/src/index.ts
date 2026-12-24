import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { loadConfig, type AppConfig } from './config.js';
import { GuitarDb } from './db.js';
import {
  buildAppleMobileConfig,
  getCertPaths,
  getServerInfo,
  hasCaCert,
  hasTlsCerts,
  pemToDerBuffer,
  renderCertSetupHtml,
} from './certs.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerSessionRoutes } from './routes/sessions.js';
import { registerRecordingRoutes } from './routes/recordings.js';
import { registerSongRoutes } from './routes/songs.js';
import { registerAuthRoutesAndGuard } from './routes/auth.js';
import { registerAiRoutes } from './routes/ai.js';
import { registerDiaryRoutes } from './routes/diary.js';
import { registerChordSongRoutes } from './routes/chordSongs.js';

export async function buildAppServer(
  config: AppConfig,
  db: GuitarDb,
  options?: { https?: { key: Buffer; cert: Buffer } }
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    ...(options?.https ? { https: options.https } : {}),
  });

  await app.register(cors, { origin: true });
  await app.register(multipart, {
    limits: {
      fileSize: 30 * 1024 * 1024, // 30 MB max recording upload
    },
  });

  // Authentication routes & global /api/* session guard
  await registerAuthRoutesAndGuard(app, db);

  // Health & Server info
  app.get('/api/health', async () => ({ ok: true, version: config.version }));
  app.get('/api/server-info', async (req) => {
    return getServerInfo(config, req.headers.host);
  });

  // Local Root CA download endpoints:
  // 1) PEM .crt (Android, Windows, Linux)
  app.get('/certs/guitarlearn-ca.crt', async (_req, reply) => {
    const { caCert } = getCertPaths(config);
    if (!fs.existsSync(caCert)) {
      return reply.code(404).send({ error: 'CA certificate not generated' });
    }
    reply.header('Content-Type', 'application/x-x509-ca-cert');
    reply.header('Content-Disposition', 'attachment; filename="guitarlearn-ca.crt"');
    return reply.send(fs.readFileSync(caCert));
  });

  // 2) DER .cer (alternative binary format for older Android/Windows/macOS)
  app.get('/certs/guitarlearn-ca.cer', async (_req, reply) => {
    const { caCert } = getCertPaths(config);
    if (!fs.existsSync(caCert)) {
      return reply.code(404).send({ error: 'CA certificate not generated' });
    }
    const der = pemToDerBuffer(fs.readFileSync(caCert, 'utf8'));
    reply.header('Content-Type', 'application/pkix-cert');
    reply.header('Content-Disposition', 'attachment; filename="guitarlearn-ca.cer"');
    return reply.send(der);
  });

  // 3) Native Apple Configuration Profile (.mobileconfig) for 1-click install on iOS & macOS
  app.get('/certs/guitarlearn-ca.mobileconfig', async (_req, reply) => {
    const { caCert } = getCertPaths(config);
    if (!fs.existsSync(caCert)) {
      return reply.code(404).send({ error: 'CA certificate not generated' });
    }
    const profile = buildAppleMobileConfig(fs.readFileSync(caCert, 'utf8'));
    reply.header('Content-Type', 'application/x-apple-aspen-config');
    return reply.send(profile);
  });

  // Mobile / LAN HTTPS onboarding wizard
  app.get('/setup-mobile', async (req, reply) => {
    const info = await getServerInfo(config, req.headers.host);
    reply.header('Content-Type', 'text/html; charset=utf-8');
    return reply.send(renderCertSetupHtml(info));
  });

  // Core API routes
  await registerSettingsRoutes(app, db);
  await registerSessionRoutes(app, db);
  await registerRecordingRoutes(app, db, config);
  await registerSongRoutes(app, db);
  await registerAiRoutes(app, db);
  await registerDiaryRoutes(app, db);
  await registerChordSongRoutes(app, db);

  // Serve built React frontend if available
  const hasFrontend = fs.existsSync(path.join(config.clientDistDir, 'index.html'));
  if (hasFrontend) {
    await app.register(fastifyStatic, {
      root: config.clientDistDir,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler(async (req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/certs/')) {
        return reply.code(404).send({ error: 'Not found' });
      }
      // Несуществующий файл — это 404, а не главная страница: иначе клиент примет HTML за модель нейросети
      if (path.extname(req.url.split('?')[0])) {
        return reply.code(404).type('text/plain').send('Not found');
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}

async function start(): Promise<void> {
  const config = loadConfig();
  const db = new GuitarDb(config.dbPath);

  // Emergency self-hosted password reset via RESET_AUTH=true env variable
  if ((process.env.RESET_AUTH ?? '').toLowerCase() === 'true') {
    db.resetAdminAuth();
    console.log('[GuitarLearn] RESET_AUTH=true: admin password cleared, first-run setup enabled.');
  }

  const tlsReady = config.enableTls && hasTlsCerts(config);

  if (tlsReady) {
    const { serverCert, serverKey } = getCertPaths(config);
    const httpsApp = await buildAppServer(config, db, {
      https: {
        cert: fs.readFileSync(serverCert),
        key: fs.readFileSync(serverKey),
      },
    });

    await httpsApp.listen({ host: '0.0.0.0', port: config.httpsPort });
    console.log(`[GuitarLearn] HTTPS app listening on https://0.0.0.0:${config.httpsPort}`);

    // Companion HTTP server on HTTP_PORT:
    // - Serves /certs/guitarlearn-ca.crt and /setup-mobile for easy LAN/phone certificate install
    // - On localhost/127.0.0.1 works directly as the app too!
    const httpApp = await buildAppServer(config, db);
    httpApp.addHook('onRequest', async (req, reply) => {
      const host = (req.headers.host || '').split(':')[0];
      const isLocalhost = host === 'localhost' || host === '127.0.0.1';
      if (
        !isLocalhost &&
        req.url === '/' &&
        hasCaCert(config)
      ) {
        const info = await getServerInfo(config, req.headers.host);
        reply.header('Content-Type', 'text/html; charset=utf-8');
        return reply.send(renderCertSetupHtml(info));
      }
    });

    await httpApp.listen({ host: '0.0.0.0', port: config.httpPort });
    console.log(
      `[GuitarLearn] HTTP setup/local server listening on http://0.0.0.0:${config.httpPort}`
    );
  } else {
    const httpApp = await buildAppServer(config, db);
    await httpApp.listen({ host: '0.0.0.0', port: config.httpPort });
    console.log(`[GuitarLearn] HTTP server listening on http://0.0.0.0:${config.httpPort}`);
  }
}

// Only start server when executed directly (not when imported by tests)
const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith(
  process.argv[1].endsWith('.ts') ? 'index.ts' : 'index.js'
);
if (isMain) {
  start().catch((err) => {
    console.error('[GuitarLearn] Fatal startup error:', err);
    process.exit(1);
  });
}
