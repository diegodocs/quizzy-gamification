import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { actionEmail, type Mailer } from './mailer.js';

export interface Deps {
  db: Db;
  config: Config;
  mailer: Mailer;
}

export interface AuthUser {
  id: number;
  email: string;
  alias: string;
  avatar: Avatar;
  emailVerified: boolean;
}

export const avatarSchema = z.object({
  base: z.string().min(1).max(32),
  bg: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  accessory: z.string().max(32).default(''),
});
export type Avatar = z.infer<typeof avatarSchema>;

const aliasSchema = z.string().trim().min(2).max(24);
const passwordSchema = z.string().min(8).max(128);
const emailSchema = z.string().trim().toLowerCase().email().max(254);

export const COOKIE = 'qz_session';
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const VERIFY_TTL_MS = 24 * 3600 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `s1$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [v, saltB64, hashB64] = stored.split('$');
  if (v !== 's1' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

interface UserRow {
  id: number;
  email: string;
  alias: string;
  avatar_json: string;
  email_verified: number;
  pass_hash: string;
}

const toAuthUser = (r: UserRow): AuthUser => ({
  id: r.id,
  email: r.email,
  alias: r.alias,
  avatar: JSON.parse(r.avatar_json),
  emailVerified: !!r.email_verified,
});

export function getUserBySessionToken(db: Db, token: string | undefined): AuthUser | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.* FROM auth_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(sha256(token), Date.now()) as UserRow | undefined;
  return row ? toAuthUser(row) : null;
}

/** Only same-site relative paths are allowed as post-login redirects. */
export function safeNext(next: string | undefined | null): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return null;
  return next.slice(0, 200);
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

export function registerAuth(app: FastifyInstance, { db, config, mailer }: Deps) {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    req.user = getUserBySessionToken(db, req.cookies?.[COOKIE]);
  });

  const setSession = (reply: FastifyReply, userId: number) => {
    const token = newToken();
    db.prepare('INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(
      sha256(token),
      userId,
      Date.now() + SESSION_TTL_MS,
    );
    reply.setCookie(COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      maxAge: SESSION_TTL_MS / 1000,
    });
  };

  const issueToken = (userId: number, type: 'verify' | 'reset', ttl: number, next?: string | null) => {
    const token = newToken();
    db.prepare('DELETE FROM email_tokens WHERE user_id = ? AND type = ? AND used_at IS NULL').run(userId, type);
    db.prepare('INSERT INTO email_tokens (user_id, type, token_hash, next_path, expires_at) VALUES (?,?,?,?,?)').run(
      userId,
      type,
      sha256(token),
      next ?? null,
      Date.now() + ttl,
    );
    return token;
  };

  const sendVerification = async (user: { id: number; email: string }, next: string | null) => {
    const token = issueToken(user.id, 'verify', VERIFY_TTL_MS, next);
    const url = `${config.publicUrl}/verify?token=${token}`;
    await mailer.send(
      actionEmail({
        to: user.email,
        subject: 'Confirm your Quizzy account',
        intro: 'Welcome to Quizzy! Confirm your email to start playing.',
        button: 'Confirm my email',
        url,
      }),
    );
  };

  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });
  const parse = <T extends z.ZodTypeAny>(schema: T, body: unknown, reply: FastifyReply): z.infer<T> | undefined => {
    const r = schema.safeParse(body);
    if (!r.success) {
      reply.code(400).send({ error: 'invalid_input', details: r.error.flatten().fieldErrors });
      return undefined;
    }
    return r.data;
  };

  app.post('/api/auth/signup', limit(10), async (req, reply) => {
    const body = parse(
      z.object({
        email: emailSchema,
        password: passwordSchema,
        alias: aliasSchema,
        avatar: avatarSchema,
        next: z.string().optional(),
      }),
      req.body,
      reply,
    );
    if (!body) return;
    const existing = db.prepare('SELECT id, email, email_verified FROM users WHERE email = ?').get(body.email) as
      | { id: number; email: string; email_verified: number }
      | undefined;
    // Same response whether or not the email exists, to avoid account enumeration.
    if (!existing) {
      const info = db
        .prepare('INSERT INTO users (email, pass_hash, alias, avatar_json) VALUES (?,?,?,?)')
        .run(body.email, hashPassword(body.password), body.alias, JSON.stringify(body.avatar));
      await sendVerification({ id: Number(info.lastInsertRowid), email: body.email }, safeNext(body.next));
    } else if (!existing.email_verified) {
      await sendVerification(existing, safeNext(body.next));
    }
    return { ok: true };
  });

  app.post('/api/auth/resend', limit(5), async (req, reply) => {
    const body = parse(z.object({ email: emailSchema, next: z.string().optional() }), req.body, reply);
    if (!body) return;
    const u = db.prepare('SELECT id, email, email_verified FROM users WHERE email = ?').get(body.email) as
      | { id: number; email: string; email_verified: number }
      | undefined;
    if (u && !u.email_verified) await sendVerification(u, safeNext(body.next));
    return { ok: true };
  });

  app.post('/api/auth/verify', limit(20), async (req, reply) => {
    const body = parse(z.object({ token: z.string().min(10).max(100) }), req.body, reply);
    if (!body) return;
    const row = db
      .prepare(`SELECT id, user_id, next_path FROM email_tokens WHERE token_hash = ? AND type = 'verify' AND used_at IS NULL AND expires_at > ?`)
      .get(sha256(body.token), Date.now()) as { id: number; user_id: number; next_path: string | null } | undefined;
    if (!row) return reply.code(400).send({ error: 'invalid_or_expired_token' });
    db.transaction(() => {
      db.prepare('UPDATE email_tokens SET used_at = ? WHERE id = ?').run(Date.now(), row.id);
      db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(row.user_id);
    })();
    setSession(reply, row.user_id);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id) as UserRow;
    return { user: toAuthUser(user), next: row.next_path };
  });

  app.post('/api/auth/login', limit(10), async (req, reply) => {
    const body = parse(z.object({ email: emailSchema, password: z.string().min(1).max(128) }), req.body, reply);
    if (!body) return;
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(body.email) as UserRow | undefined;
    if (!u || !verifyPassword(body.password, u.pass_hash)) return reply.code(401).send({ error: 'invalid_credentials' });
    if (!u.email_verified) return reply.code(403).send({ error: 'email_not_verified' });
    setSession(reply, u.id);
    return { user: toAuthUser(u) };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies?.[COOKIE];
    if (token) db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(sha256(token));
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.post('/api/auth/forgot', limit(5), async (req, reply) => {
    const body = parse(z.object({ email: emailSchema }), req.body, reply);
    if (!body) return;
    const u = db.prepare('SELECT id, email FROM users WHERE email = ? AND email_verified = 1').get(body.email) as
      | { id: number; email: string }
      | undefined;
    if (u) {
      const token = issueToken(u.id, 'reset', RESET_TTL_MS);
      await mailer.send(
        actionEmail({
          to: u.email,
          subject: 'Reset your Quizzy password',
          intro: 'We received a request to reset your password. This link is valid for 1 hour.',
          button: 'Choose a new password',
          url: `${config.publicUrl}/reset?token=${token}`,
        }),
      );
    }
    return { ok: true };
  });

  app.post('/api/auth/reset', limit(10), async (req, reply) => {
    const body = parse(z.object({ token: z.string().min(10).max(100), password: passwordSchema }), req.body, reply);
    if (!body) return;
    const row = db
      .prepare(`SELECT id, user_id FROM email_tokens WHERE token_hash = ? AND type = 'reset' AND used_at IS NULL AND expires_at > ?`)
      .get(sha256(body.token), Date.now()) as { id: number; user_id: number } | undefined;
    if (!row) return reply.code(400).send({ error: 'invalid_or_expired_token' });
    db.transaction(() => {
      db.prepare('UPDATE email_tokens SET used_at = ? WHERE id = ?').run(Date.now(), row.id);
      db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(body.password), row.user_id);
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(row.user_id);
    })();
    return { ok: true };
  });

  app.get('/api/me', async (req) => ({ user: req.user }));

  app.patch('/api/me', async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: 'unauthorized' });
    const body = parse(z.object({ alias: aliasSchema.optional(), avatar: avatarSchema.optional() }), req.body, reply);
    if (!body) return;
    db.prepare('UPDATE users SET alias = COALESCE(?, alias), avatar_json = COALESCE(?, avatar_json) WHERE id = ?').run(
      body.alias ?? null,
      body.avatar ? JSON.stringify(body.avatar) : null,
      req.user.id,
    );
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id) as UserRow;
    return { user: toAuthUser(u) };
  });
}

export function requireUser(req: FastifyRequest, reply: FastifyReply): AuthUser | null {
  if (!req.user) {
    reply.code(401).send({ error: 'unauthorized' });
    return null;
  }
  return req.user;
}
