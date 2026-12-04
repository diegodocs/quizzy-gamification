import fs from 'node:fs';
import path from 'node:path';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { registerAuth, type Deps } from './auth.js';
import { registerQuizzes } from './quizzes.js';

export async function buildApp(deps: Deps) {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test' && { level: 'info' }, trustProxy: true });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  app.get('/healthz', async () => ({ status: 'ok' }));
  registerAuth(app, deps);
  registerQuizzes(app, deps);

  const webDir = deps.config.webDir;
  if (webDir && fs.existsSync(webDir)) {
    await app.register(fastifyStatic, { root: path.resolve(webDir), wildcard: false });
    // SPA fallback for client-side routes
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/socket.io/')) return reply.code(404).send({ error: 'not_found' });
      return reply.sendFile('index.html');
    });
  }
  return app;
}
