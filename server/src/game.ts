import crypto from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { getUserBySessionToken, COOKIE, type AuthUser, type Avatar, type Deps } from './auth.js';
import { loadQuiz, type QuizFull } from './quizzes.js';
import { computePoints, rankPlayers } from './scoring.js';

export type Phase = 'lobby' | 'question' | 'reveal' | 'finished';

interface AnswerRecord {
  optionId: number | null;
  optionText: string | null;
  correct: boolean;
  responseMs: number | null;
  points: number;
}

interface Player {
  userId: number;
  alias: string;
  avatar: Avatar;
  score: number;
  totalCorrectMs: number;
  history: AnswerRecord[];
}

interface Game {
  sessionId: number;
  pin: string;
  hostId: number;
  quiz: QuizFull;
  phase: Phase;
  index: number;
  questionStartedAt: number;
  questionEndsAt: number;
  players: Map<number, Player>;
  current: Map<number, { optionId: number; ms: number }>;
  timer: NodeJS.Timeout | null;
  sockets: Map<string, { role: 'host' | 'player'; userId: number }>;
  lastCounts: Record<number, number>;
  lastActivity: number;
}

const GRACE_MS = 400;
const IDLE_CLEANUP_MS = 3 * 3600 * 1000;

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

type Ack = (res: { ok: boolean; error?: string; [k: string]: unknown }) => void;

export function attachGame(httpServer: HttpServer, deps: Deps) {
  const { db } = deps;
  const io = new Server(httpServer, { serveClient: false });
  const games = new Map<string, Game>();

  const newPin = () => {
    for (;;) {
      const pin = String(crypto.randomInt(100000, 1000000));
      if (!games.has(pin)) return pin;
    }
  };

  const leaderboard = (g: Game) =>
    rankPlayers([...g.players.values()]).map((p) => ({
      userId: p.userId,
      alias: p.alias,
      avatar: p.avatar,
      score: p.score,
      rank: p.rank,
    }));

  function stateFor(g: Game, role: 'host' | 'player', userId: number) {
    const q = g.quiz.questions[g.index];
    const base: Record<string, unknown> = {
      pin: g.pin,
      sessionId: g.sessionId,
      phase: g.phase,
      role,
      quizTitle: g.quiz.title,
      totalQuestions: g.quiz.questions.length,
      questionIndex: g.index,
      serverNow: Date.now(),
      players: [...g.players.values()].map((p) => ({ userId: p.userId, alias: p.alias, avatar: p.avatar })),
    };
    if ((g.phase === 'question' || g.phase === 'reveal') && q) {
      base.question = {
        text: q.text,
        timeLimitMs: q.timeLimitS * 1000,
        startedAt: g.questionStartedAt,
        endsAt: g.questionEndsAt,
        options: q.options.map((o) => ({ id: o.id, text: o.text })),
      };
      base.answeredCount = g.current.size;
    }
    if (g.phase === 'reveal' && q) {
      base.reveal = {
        correctOptionIds: q.options.filter((o) => o.isCorrect).map((o) => o.id),
        counts: g.lastCounts,
        leaderboard: leaderboard(g).slice(0, 5),
      };
    }
    if (g.phase === 'finished') {
      const lb = leaderboard(g);
      base.leaderboard = lb;
      base.podium = lb.filter((p) => p.rank <= 3).slice(0, 3);
    }
    if (role === 'player') {
      const me = g.players.get(userId);
      const mine = g.current.get(userId);
      const last = me?.history[g.index];
      const lb = g.phase === 'reveal' || g.phase === 'finished' ? leaderboard(g) : [];
      base.you = {
        score: me?.score ?? 0,
        rank: lb.find((p) => p.userId === userId)?.rank ?? null,
        answered: !!mine,
        selectedOptionId: mine?.optionId ?? null,
        lastResult: g.phase === 'reveal' && last ? { correct: last.correct, points: last.points } : null,
      };
    }
    return base;
  }

  const emitTo = (g: Game, socketId: string) => {
    const info = g.sockets.get(socketId);
    if (info) io.to(socketId).emit('game:state', stateFor(g, info.role, info.userId));
  };
  const broadcast = (g: Game, onlyHost = false) => {
    g.lastActivity = Date.now();
    for (const [sid, info] of g.sockets) if (!onlyHost || info.role === 'host') emitTo(g, sid);
  };

  function openQuestion(g: Game, index: number) {
    const q = g.quiz.questions[index];
    g.index = index;
    g.phase = 'question';
    g.current = new Map();
    g.questionStartedAt = Date.now();
    g.questionEndsAt = g.questionStartedAt + q.timeLimitS * 1000;
    if (g.timer) clearTimeout(g.timer);
    g.timer = setTimeout(() => closeQuestion(g), q.timeLimitS * 1000 + GRACE_MS);
    broadcast(g);
  }

  function closeQuestion(g: Game) {
    if (g.phase !== 'question') return;
    if (g.timer) clearTimeout(g.timer);
    g.timer = null;
    const q = g.quiz.questions[g.index];
    const limitMs = q.timeLimitS * 1000;
    const counts: Record<number, number> = {};
    const ins = db.prepare(
      `INSERT OR REPLACE INTO game_answers (session_id, user_id, question_position, question_text, option_text, correct, response_ms, points)
       VALUES (?,?,?,?,?,?,?,?)`,
    );
    db.transaction(() => {
      for (const p of g.players.values()) {
        const a = g.current.get(p.userId);
        const opt = a ? q.options.find((o) => o.id === a.optionId) : undefined;
        const correct = !!opt?.isCorrect;
        const points = correct ? computePoints(q.points, a!.ms, limitMs) : 0;
        if (opt) counts[opt.id] = (counts[opt.id] ?? 0) + 1;
        p.history[g.index] = {
          optionId: opt?.id ?? null,
          optionText: opt?.text ?? null,
          correct,
          responseMs: a?.ms ?? null,
          points,
        };
        p.score += points;
        if (correct) p.totalCorrectMs += Math.min(a!.ms, limitMs);
        ins.run(g.sessionId, p.userId, g.index, q.text, opt?.text ?? null, correct ? 1 : 0, a?.ms ?? null, points);
      }
    })();
    g.lastCounts = counts;
    g.phase = 'reveal';
    broadcast(g);
  }

  function finish(g: Game) {
    if (g.phase === 'finished') return;
    if (g.timer) clearTimeout(g.timer);
    g.timer = null;
    g.phase = 'finished';
    const ranked = rankPlayers([...g.players.values()]);
    const ins = db.prepare(
      'INSERT OR REPLACE INTO game_players (session_id, user_id, alias, avatar_json, final_score, final_rank) VALUES (?,?,?,?,?,?)',
    );
    db.transaction(() => {
      for (const p of ranked) ins.run(g.sessionId, p.userId, p.alias, JSON.stringify(p.avatar), p.score, p.rank);
      db.prepare(`UPDATE game_sessions SET ended_at = datetime('now') WHERE id = ?`).run(g.sessionId);
    })();
    broadcast(g);
  }

  io.use((socket, next) => {
    const user = getUserBySessionToken(db, parseCookies(socket.handshake.headers.cookie)[COOKIE]);
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = user;
    next();
  });

  io.on('connection', (socket: Socket) => {
    const user = socket.data.user as AuthUser;
    const gameOf = (): Game | undefined => games.get(socket.data.pin);
    const asHost = (ack: Ack, fn: (g: Game) => void) => {
      const g = gameOf();
      if (!g || g.hostId !== user.id || g.sockets.get(socket.id)?.role !== 'host') return ack?.({ ok: false, error: 'not_host' });
      fn(g);
      ack?.({ ok: true });
    };

    const attach = (g: Game, role: 'host' | 'player') => {
      socket.data.pin = g.pin;
      socket.join(g.pin);
      g.sockets.set(socket.id, { role, userId: user.id });
    };

    socket.on('host:create', (payload: { quizId?: number }, ack: Ack) => {
      const quiz = loadQuiz(db, Number(payload?.quizId));
      if (!quiz || quiz.ownerId !== user.id) return ack?.({ ok: false, error: 'quiz_not_found' });
      if (quiz.questions.length === 0) return ack?.({ ok: false, error: 'quiz_empty' });
      const pin = newPin();
      const sessionId = Number(
        db.prepare('INSERT INTO game_sessions (quiz_id, quiz_title, host_id, pin) VALUES (?,?,?,?)').run(quiz.id, quiz.title, user.id, pin)
          .lastInsertRowid,
      );
      const g: Game = {
        sessionId,
        pin,
        hostId: user.id,
        quiz,
        phase: 'lobby',
        index: -1,
        questionStartedAt: 0,
        questionEndsAt: 0,
        players: new Map(),
        current: new Map(),
        timer: null,
        sockets: new Map(),
        lastCounts: {},
        lastActivity: Date.now(),
      };
      games.set(pin, g);
      attach(g, 'host');
      ack?.({ ok: true, pin });
      emitTo(g, socket.id);
    });

    socket.on('host:rejoin', (payload: { pin?: string }, ack: Ack) => {
      const g = games.get(String(payload?.pin));
      if (!g || g.hostId !== user.id) return ack?.({ ok: false, error: 'game_not_found' });
      attach(g, 'host');
      ack?.({ ok: true, pin: g.pin });
      emitTo(g, socket.id);
    });

    socket.on('host:start', (_: unknown, ack: Ack) =>
      asHost(ack, (g) => {
        if (g.phase === 'lobby' && g.players.size > 0) openQuestion(g, 0);
      }),
    );
    socket.on('host:skip', (_: unknown, ack: Ack) => asHost(ack, (g) => closeQuestion(g)));
    socket.on('host:next', (_: unknown, ack: Ack) =>
      asHost(ack, (g) => {
        if (g.phase !== 'reveal') return;
        if (g.index + 1 < g.quiz.questions.length) openQuestion(g, g.index + 1);
        else finish(g);
      }),
    );
    socket.on('host:end', (_: unknown, ack: Ack) =>
      asHost(ack, (g) => {
        if (g.phase === 'question') closeQuestion(g);
        finish(g);
      }),
    );
    socket.on('host:kick', (payload: { userId?: number }, ack: Ack) =>
      asHost(ack, (g) => {
        if (g.phase !== 'lobby') return;
        const uid = Number(payload?.userId);
        g.players.delete(uid);
        for (const [sid, info] of g.sockets) {
          if (info.role === 'player' && info.userId === uid) {
            io.to(sid).emit('game:kicked');
            g.sockets.delete(sid);
          }
        }
        broadcast(g);
      }),
    );

    socket.on('player:join', (payload: { pin?: string }, ack: Ack) => {
      const g = games.get(String(payload?.pin ?? '').trim());
      if (!g) return ack?.({ ok: false, error: 'game_not_found' });
      if (g.hostId === user.id) return ack?.({ ok: false, error: 'host_cannot_play' });
      let p = g.players.get(user.id);
      if (!p) {
        if (g.phase !== 'lobby') return ack?.({ ok: false, error: 'game_already_started' });
        p = { userId: user.id, alias: user.alias, avatar: user.avatar, score: 0, totalCorrectMs: 0, history: [] };
        g.players.set(user.id, p);
      }
      attach(g, 'player');
      ack?.({ ok: true, pin: g.pin });
      if (g.phase === 'lobby') broadcast(g);
      else emitTo(g, socket.id);
    });

    socket.on('player:answer', (payload: { optionId?: number }, ack: Ack) => {
      const g = gameOf();
      const info = g?.sockets.get(socket.id);
      if (!g || info?.role !== 'player') return ack?.({ ok: false, error: 'not_in_game' });
      const now = Date.now();
      if (g.phase !== 'question' || now > g.questionEndsAt + GRACE_MS) return ack?.({ ok: false, error: 'question_closed' });
      if (g.current.has(user.id)) return ack?.({ ok: false, error: 'already_answered' });
      const q = g.quiz.questions[g.index];
      const optionId = Number(payload?.optionId);
      if (!q.options.some((o) => o.id === optionId)) return ack?.({ ok: false, error: 'invalid_option' });
      g.current.set(user.id, { optionId, ms: Math.max(0, now - g.questionStartedAt) });
      ack?.({ ok: true });
      emitTo(g, socket.id);
      if (g.current.size >= g.players.size) closeQuestion(g);
      else broadcast(g, true);
    });

    socket.on('disconnect', () => {
      const g = gameOf();
      g?.sockets.delete(socket.id);
    });
  });

  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [pin, g] of games) {
      if (now - g.lastActivity > IDLE_CLEANUP_MS || (g.phase === 'finished' && now - g.lastActivity > 3600 * 1000)) {
        if (g.timer) clearTimeout(g.timer);
        if (g.phase !== 'finished') finish(g);
        games.delete(pin);
      }
    }
  }, 60_000);
  sweeper.unref();

  return {
    io,
    games,
    close: async () => {
      clearInterval(sweeper);
      for (const g of games.values()) if (g.timer) clearTimeout(g.timer);
      await new Promise<void>((r) => io.close(() => r()));
    },
  };
}
