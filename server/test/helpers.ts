import type { AddressInfo } from 'node:net';
import { io as ioc, type Socket } from 'socket.io-client';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { attachGame } from '../src/game.js';
import { ConsoleMailer } from '../src/mailer.js';

export const avatar = { base: '🦊', bg: '#ffcc00', accessory: '👑' };

export async function makeServer() {
  const config = loadConfig({ PUBLIC_URL: 'http://test.local' } as NodeJS.ProcessEnv);
  const db = openDb(':memory:');
  const mailer = new ConsoleMailer(true);
  const deps = { db, config, mailer };
  const app = await buildApp(deps);
  await app.ready();
  const game = attachGame(app.server, deps);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;

  const lastToken = (kind: 'verify' | 'reset') => {
    const mail = [...mailer.outbox].reverse().find((m) => m.text.includes(`/${kind}?token=`));
    return mail!.text.match(/token=([\w-]+)/)![1];
  };

  /** Creates a verified user via the real signup + email-confirmation flow, returns its session cookie. */
  async function createUser(email: string, alias: string, password = 'password123') {
    await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { email, password, alias, avatar } });
    const res = await app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token: lastToken('verify') } });
    const setCookie = res.cookies[0];
    const cookie = `${setCookie.name}=${setCookie.value}`;
    return { cookie, user: res.json().user as { id: number; alias: string } };
  }

  const connect = (cookie: string): Promise<Socket> =>
    new Promise((resolve, reject) => {
      const s = ioc(base, { extraHeaders: { cookie }, transports: ['websocket'], reconnection: false });
      s.on('connect', () => resolve(s));
      s.on('connect_error', reject);
    });

  return {
    app,
    db,
    mailer,
    lastToken,
    createUser,
    connect,
    close: async () => {
      await game.close();
      await app.close();
      db.close();
    },
  };
}

export const emit = <T = Record<string, unknown>>(s: Socket, event: string, payload?: unknown) =>
  new Promise<T & { ok: boolean; error?: string }>((resolve) => s.emit(event, payload, resolve));

/** Resolves with the next game:state that satisfies the predicate. */
export const waitState = (s: Socket, pred: (st: any) => boolean, timeout = 5000) =>
  new Promise<any>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('waitState timeout')), timeout);
    const handler = (st: any) => {
      if (pred(st)) {
        clearTimeout(t);
        s.off('game:state', handler);
        resolve(st);
      }
    };
    s.on('game:state', handler);
  });
