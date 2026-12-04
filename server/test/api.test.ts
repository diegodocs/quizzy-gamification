import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { avatar, makeServer } from './helpers.js';

let s: Awaited<ReturnType<typeof makeServer>>;
beforeAll(async () => {
  s = await makeServer();
});
afterAll(() => s.close());

const quizPayload = {
  title: 'Geo',
  description: 'Capitals',
  questions: [
    {
      text: 'Capital of France?',
      timeLimitS: 10,
      points: 1000,
      options: [
        { text: 'Paris', isCorrect: true },
        { text: 'Rome', isCorrect: false },
      ],
    },
  ],
};

describe('auth', () => {
  it('requires email confirmation before login, then logs in', async () => {
    const payload = { email: 'Ann@Example.com', password: 'password123', alias: 'Ann', avatar, next: '/join/123456' };
    expect((await s.app.inject({ method: 'POST', url: '/api/auth/signup', payload })).statusCode).toBe(200);
    expect(s.mailer.outbox.at(-1)!.to).toBe('ann@example.com');

    const early = await s.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'ann@example.com', password: 'password123' } });
    expect(early.statusCode).toBe(403);

    const verify = await s.app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token: s.lastToken('verify') } });
    expect(verify.statusCode).toBe(200);
    expect(verify.json().next).toBe('/join/123456');
    expect(verify.cookies[0].name).toBe('qz_session');

    const reuse = await s.app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token: s.lastToken('verify') } });
    expect(reuse.statusCode).toBe(400);

    const bad = await s.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'ann@example.com', password: 'wrongpass1' } });
    expect(bad.statusCode).toBe(401);
    const ok = await s.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'ann@example.com', password: 'password123' } });
    expect(ok.statusCode).toBe(200);
  });

  it('drops unsafe redirect targets', async () => {
    await s.app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email: 'evil@example.com', password: 'password123', alias: 'Evil', avatar, next: '//evil.com' },
    });
    const v = await s.app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token: s.lastToken('verify') } });
    expect(v.json().next).toBeNull();
  });

  it('resets password via emailed single-use token and revokes old sessions', async () => {
    const { cookie } = await s.createUser('bob@example.com', 'Bob');
    expect((await s.app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).json().user.alias).toBe('Bob');

    await s.app.inject({ method: 'POST', url: '/api/auth/forgot', payload: { email: 'bob@example.com' } });
    const token = s.lastToken('reset');
    const reset = await s.app.inject({ method: 'POST', url: '/api/auth/reset', payload: { token, password: 'newpassword1' } });
    expect(reset.statusCode).toBe(200);
    expect((await s.app.inject({ method: 'POST', url: '/api/auth/reset', payload: { token, password: 'another12345' } })).statusCode).toBe(400);

    expect((await s.app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).json().user).toBeNull();
    const login = await s.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'bob@example.com', password: 'newpassword1' } });
    expect(login.statusCode).toBe(200);
  });

  it('does not reveal whether an email is registered on forgot', async () => {
    const before = s.mailer.outbox.length;
    const r = await s.app.inject({ method: 'POST', url: '/api/auth/forgot', payload: { email: 'nobody@example.com' } });
    expect(r.statusCode).toBe(200);
    expect(s.mailer.outbox.length).toBe(before);
  });

  it('updates alias and avatar', async () => {
    const { cookie } = await s.createUser('cy@example.com', 'Cy');
    const r = await s.app.inject({
      method: 'PATCH',
      url: '/api/me',
      headers: { cookie },
      payload: { alias: 'Sneaky Taco', avatar: { base: '🌮', bg: '#00ff00', accessory: '🕶️' } },
    });
    expect(r.json().user.alias).toBe('Sneaky Taco');
    expect(r.json().user.avatar.base).toBe('🌮');
  });
});

describe('quizzes', () => {
  it('requires auth, validates, and isolates owners', async () => {
    expect((await s.app.inject({ method: 'GET', url: '/api/quizzes' })).statusCode).toBe(401);
    const a = await s.createUser('qa@example.com', 'QA');
    const b = await s.createUser('qb@example.com', 'QB');

    const noCorrect = { ...quizPayload, questions: [{ ...quizPayload.questions[0], options: [{ text: 'x', isCorrect: false }, { text: 'y', isCorrect: false }] }] };
    expect((await s.app.inject({ method: 'POST', url: '/api/quizzes', headers: { cookie: a.cookie }, payload: noCorrect })).statusCode).toBe(400);

    const created = await s.app.inject({ method: 'POST', url: '/api/quizzes', headers: { cookie: a.cookie }, payload: quizPayload });
    expect(created.statusCode).toBe(201);
    const id = created.json().quiz.id;

    expect((await s.app.inject({ method: 'GET', url: `/api/quizzes/${id}`, headers: { cookie: b.cookie } })).statusCode).toBe(404);

    const upd = await s.app.inject({
      method: 'PUT',
      url: `/api/quizzes/${id}`,
      headers: { cookie: a.cookie },
      payload: { ...quizPayload, title: 'Geo 2' },
    });
    expect(upd.json().quiz.title).toBe('Geo 2');
    const list = await s.app.inject({ method: 'GET', url: '/api/quizzes', headers: { cookie: a.cookie } });
    expect(list.json().quizzes).toHaveLength(1);
    expect((await s.app.inject({ method: 'DELETE', url: `/api/quizzes/${id}`, headers: { cookie: a.cookie } })).statusCode).toBe(200);
  });
});
