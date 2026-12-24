import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { GuitarDb } from '../db.js';
import type { AuthStatus } from '../../../shared/types.js';

export const SESSION_COOKIE_NAME = 'gl_session';
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days

// Simple in-memory rate limiter for failed logins (per IP)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, storedHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(storedHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function extractSessionToken(req: FastifyRequest): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [k, ...rest] = part.trim().split('=');
    if (k === SESSION_COOKIE_NAME) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

function isSecureRequest(req: FastifyRequest): boolean {
  if (req.protocol === 'https') return true;
  const xfProto = req.headers['x-forwarded-proto'];
  if (typeof xfProto === 'string' && xfProto.toLowerCase().includes('https')) return true;
  return false;
}

function setSessionCookie(req: FastifyRequest, reply: FastifyReply, rawToken: string): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
  ];
  if (isSecureRequest(req)) {
    attrs.push('Secure');
  }
  reply.header('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(reply: FastifyReply): void {
  reply.header(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

export function getAuthenticatedUser(
  req: FastifyRequest,
  db: GuitarDb
): { username: string } | null {
  const token = extractSessionToken(req);
  if (!token) return null;
  return db.getAuthSession(hashToken(token));
}

const PUBLIC_API_PATHS = new Set([
  '/api/health',
  '/api/auth/status',
  '/api/auth/setup',
  '/api/auth/login',
  '/api/auth/logout',
]);

export async function registerAuthRoutesAndGuard(
  app: FastifyInstance,
  db: GuitarDb
): Promise<void> {
  // Global API authentication guard
  app.addHook('onRequest', async (req, reply) => {
    const pathname = (req.url || '').split('?')[0];
    if (!pathname.startsWith('/api/')) {
      return;
    }
    if (PUBLIC_API_PATHS.has(pathname)) {
      return;
    }

    const admin = db.getAdminAuth();
    if (!admin) {
      return reply.code(401).send({
        error: 'Требуется первичная настройка пароля администратора.',
        setupRequired: true,
      });
    }

    const user = getAuthenticatedUser(req, db);
    if (!user) {
      return reply.code(401).send({
        error: 'Требуется авторизация.',
        setupRequired: false,
      });
    }
  });

  app.get('/api/auth/status', async (req): Promise<AuthStatus> => {
    const admin = db.getAdminAuth();
    if (!admin) {
      return {
        setupRequired: true,
        authenticated: false,
        username: null,
      };
    }
    const user = getAuthenticatedUser(req, db);
    return {
      setupRequired: false,
      authenticated: Boolean(user),
      username: user?.username ?? null,
    };
  });

  // First-run admin password setup (allowed ONLY once when no admin exists)
  app.post<{ Body: { username?: string; password?: string } }>(
    '/api/auth/setup',
    async (req, reply) => {
      if (db.getAdminAuth()) {
        return reply
          .code(409)
          .send({ error: 'Пароль администратора уже задан. Войдите в систему.' });
      }

      const username = (req.body?.username || 'admin').trim();
      const password = req.body?.password || '';
      if (password.length < 6) {
        return reply
          .code(400)
          .send({ error: 'Пароль должен содержать минимум 6 символов.' });
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const hash = hashPassword(password, salt);
      db.setAdminAuth(username, hash, salt);

      const rawToken = crypto.randomBytes(32).toString('hex');
      db.createAuthSession(hashToken(rawToken), username);
      setSessionCookie(req, reply, rawToken);

      return reply.code(201).send({
        setupRequired: false,
        authenticated: true,
        username,
      } satisfies AuthStatus);
    }
  );

  // Login with admin password
  app.post<{ Body: { username?: string; password?: string } }>(
    '/api/auth/login',
    async (req, reply) => {
      const admin = db.getAdminAuth();
      if (!admin) {
        return reply
          .code(400)
          .send({ error: 'Сначала задайте пароль администратора.' });
      }

      const ip = req.ip || 'unknown';
      const now = Date.now();
      const entry = loginAttempts.get(ip);
      if (entry && entry.resetAt > now && entry.count >= 10) {
        return reply
          .code(429)
          .send({ error: 'Слишком много неудачных попыток. Подождите 5 минут.' });
      }

      const password = req.body?.password || '';
      const providedUser = req.body?.username?.trim();
      const userOk = !providedUser || providedUser.toLowerCase() === admin.username.toLowerCase();
      const passOk = verifyPassword(password, admin.salt, admin.passwordHash);

      if (!userOk || !passOk) {
        const nextCount = entry && entry.resetAt > now ? entry.count + 1 : 1;
        loginAttempts.set(ip, { count: nextCount, resetAt: now + 5 * 60_000 });
        return reply.code(401).send({ error: 'Неверный логин или пароль.' });
      }

      loginAttempts.delete(ip);
      const rawToken = crypto.randomBytes(32).toString('hex');
      db.createAuthSession(hashToken(rawToken), admin.username);
      setSessionCookie(req, reply, rawToken);

      return {
        setupRequired: false,
        authenticated: true,
        username: admin.username,
      } satisfies AuthStatus;
    }
  );

  // Logout current session
  app.post('/api/auth/logout', async (req, reply) => {
    const token = extractSessionToken(req);
    if (token) {
      db.deleteAuthSession(hashToken(token));
    }
    clearSessionCookie(reply);
    return { ok: true };
  });

  // Change password (protected by global guard)
  app.post<{ Body: { currentPassword?: string; newPassword?: string } }>(
    '/api/auth/change-password',
    async (req, reply) => {
      const admin = db.getAdminAuth();
      if (!admin) {
        return reply.code(400).send({ error: 'Администратор не настроен.' });
      }
      const currentPassword = req.body?.currentPassword || '';
      const newPassword = req.body?.newPassword || '';

      if (!verifyPassword(currentPassword, admin.salt, admin.passwordHash)) {
        return reply.code(401).send({ error: 'Текущий пароль указан неверно.' });
      }
      if (newPassword.length < 6) {
        return reply
          .code(400)
          .send({ error: 'Новый пароль должен содержать минимум 6 символов.' });
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const hash = hashPassword(newPassword, salt);
      db.setAdminAuth(admin.username, hash, salt);

      // Invalidate old sessions on other devices and refresh current session
      db.deleteAllAuthSessions();
      const rawToken = crypto.randomBytes(32).toString('hex');
      db.createAuthSession(hashToken(rawToken), admin.username);
      setSessionCookie(req, reply, rawToken);

      return { ok: true };
    }
  );
}
