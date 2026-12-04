import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emit, makeServer, waitState } from './helpers.js';

let s: Awaited<ReturnType<typeof makeServer>>;
beforeAll(async () => {
  s = await makeServer();
});
afterAll(() => s.close());

describe('live game', () => {
  it('runs a full game: scoring by correctness+speed, ranking, podium, history', async () => {
    const host = await s.createUser('host@example.com', 'Host');
    const p1 = await s.createUser('p1@example.com', 'Fast');
    const p2 = await s.createUser('p2@example.com', 'Slow');
    const p3 = await s.createUser('p3@example.com', 'Wrong');

    const quiz = (
      await s.app.inject({
        method: 'POST',
        url: '/api/quizzes',
        headers: { cookie: host.cookie },
        payload: {
          title: 'Math',
          questions: [
            { text: '1+1?', timeLimitS: 10, points: 1000, options: [{ text: '2', isCorrect: true }, { text: '3', isCorrect: false }] },
            { text: '2+2?', timeLimitS: 10, points: 1000, options: [{ text: '4', isCorrect: true }, { text: '5', isCorrect: false }] },
          ],
        },
      })
    ).json().quiz;

    const hs = await s.connect(host.cookie);
    const created = await emit<{ pin: string }>(hs, 'host:create', { quizId: quiz.id });
    expect(created.ok).toBe(true);
    const pin = created.pin;

    const [s1, s2, s3] = await Promise.all([s.connect(p1.cookie), s.connect(p2.cookie), s.connect(p3.cookie)]);
    expect((await emit(s1, 'player:join', { pin })).ok).toBe(true);
    expect((await emit(s2, 'player:join', { pin })).ok).toBe(true);
    expect((await emit(s3, 'player:join', { pin })).ok).toBe(true);
    expect((await emit(hs, 'player:join', { pin })).error).toBe('host_cannot_play');
    expect((await emit(s1, 'host:start')).ok).toBe(false);

    const answerFor = (qi: number, correct: boolean) => quiz.questions[qi].options.find((o: any) => o.isCorrect === correct).id;

    for (let qi = 0; qi < 2; qi++) {
      const qState = waitState(s1, (st) => st.phase === 'question' && st.questionIndex === qi);
      expect((await emit(hs, qi === 0 ? 'host:start' : 'host:next')).ok).toBe(true);
      const st = await qState;
      // correct answers must never leak to players while the question is open
      expect(JSON.stringify(st)).not.toContain('isCorrect');
      expect(st.reveal).toBeUndefined();

      expect((await emit(s1, 'player:answer', { optionId: answerFor(qi, true) })).ok).toBe(true);
      expect((await emit(s1, 'player:answer', { optionId: answerFor(qi, true) })).error).toBe('already_answered');
      await new Promise((r) => setTimeout(r, 120));
      expect((await emit(s2, 'player:answer', { optionId: answerFor(qi, true) })).ok).toBe(true);
      const reveal = waitState(s3, (x) => x.phase === 'reveal');
      expect((await emit(s3, 'player:answer', { optionId: answerFor(qi, false) })).ok).toBe(true);
      const r = await reveal; // all answered → closes early
      expect(r.reveal.correctOptionIds).toEqual([answerFor(qi, true)]);
      expect(r.you.lastResult).toEqual({ correct: false, points: 0 });
    }

    const finished = waitState(s1, (x) => x.phase === 'finished');
    await emit(hs, 'host:next');
    const f = await finished;
    expect(f.podium.map((p: any) => p.alias)).toEqual(['Fast', 'Slow', 'Wrong']);
    expect(f.podium.map((p: any) => p.rank)).toEqual([1, 2, 3]);
    const [first, second, third] = f.leaderboard;
    expect(first.score).toBeGreaterThan(second.score);
    expect(third.score).toBe(0);
    expect(first.score).toBeGreaterThan(1900); // answered almost instantly twice

    // late joiners cannot enter a running/finished game
    const late = await s.createUser('late@example.com', 'Late');
    const ls = await s.connect(late.cookie);
    expect((await emit(ls, 'player:join', { pin })).error).toBe('game_already_started');

    // history
    const hist = await s.app.inject({ method: 'GET', url: `/api/quizzes/${quiz.id}/history`, headers: { cookie: host.cookie } });
    const sessions = hist.json().sessions;
    expect(sessions).toHaveLength(1);
    expect(sessions[0].playerCount).toBe(3);
    expect(sessions[0].podium.map((p: any) => p.alias)).toEqual(['Fast', 'Slow', 'Wrong']);

    const detail = await s.app.inject({ method: 'GET', url: `/api/sessions/${sessions[0].id}`, headers: { cookie: host.cookie } });
    expect(detail.json().questions).toHaveLength(2);
    expect(detail.json().questions[0].correctCount).toBe(2);

    const mine = await s.app.inject({ method: 'GET', url: '/api/me/history', headers: { cookie: p2.cookie } });
    expect(mine.json().games[0]).toMatchObject({ quizTitle: 'Math', rank: 2, playerCount: 3 });

    // history survives quiz deletion/edits
    await s.app.inject({ method: 'DELETE', url: `/api/quizzes/${quiz.id}`, headers: { cookie: host.cookie } });
    const after = await s.app.inject({ method: 'GET', url: '/api/me/hosted', headers: { cookie: host.cookie } });
    expect(after.json().sessions).toHaveLength(1);

    [hs, s1, s2, s3, ls].forEach((x) => x.close());
  });

  it('rejects unauthenticated sockets and unknown pins', async () => {
    await expect(s.connect('qz_session=bogus')).rejects.toThrow();
    const u = await s.createUser('lonely@example.com', 'Lonely');
    const sock = await s.connect(u.cookie);
    expect((await emit(sock, 'player:join', { pin: '000000' })).error).toBe('game_not_found');
    sock.close();
  });

  it('closes the question when time runs out and awards no points to non-answerers', async () => {
    const host = await s.createUser('h2@example.com', 'H2');
    const p = await s.createUser('sleepy@example.com', 'Sleepy');
    const quiz = (
      await s.app.inject({
        method: 'POST',
        url: '/api/quizzes',
        headers: { cookie: host.cookie },
        payload: { title: 'T', questions: [{ text: 'q', timeLimitS: 5, points: 1000, options: [{ text: 'a', isCorrect: true }, { text: 'b', isCorrect: false }] }] },
      })
    ).json().quiz;
    const hs = await s.connect(host.cookie);
    const { pin } = await emit<{ pin: string }>(hs, 'host:create', { quizId: quiz.id });
    const ps = await s.connect(p.cookie);
    await emit(ps, 'player:join', { pin });
    const reveal = waitState(ps, (x) => x.phase === 'reveal', 8000);
    await emit(hs, 'host:start');
    const r = await reveal;
    expect(r.you.lastResult).toEqual({ correct: false, points: 0 });
    hs.close();
    ps.close();
  }, 15000);
});
