import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requireUser, type Deps } from './auth.js';
import type { Db } from './db.js';

const optionSchema = z.object({ text: z.string().trim().min(1).max(120), isCorrect: z.boolean() });
const questionSchema = z
  .object({
    text: z.string().trim().min(1).max(300),
    timeLimitS: z.number().int().min(5).max(120).default(20),
    points: z.number().int().min(100).max(2000).default(1000),
    options: z.array(optionSchema).min(2).max(4),
  })
  .refine((q) => q.options.some((o) => o.isCorrect), { message: 'at_least_one_correct_option', path: ['options'] });
export const quizSchema = z.object({
  title: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).default(''),
  questions: z.array(questionSchema).min(1).max(100),
});
export type QuizInput = z.infer<typeof quizSchema>;

export interface QuizQuestion {
  id: number;
  text: string;
  timeLimitS: number;
  points: number;
  options: { id: number; text: string; isCorrect: boolean }[];
}
export interface QuizFull {
  id: number;
  ownerId: number;
  title: string;
  description: string;
  questions: QuizQuestion[];
}

export function loadQuiz(db: Db, id: number): QuizFull | null {
  const q = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id) as
    | { id: number; owner_id: number; title: string; description: string }
    | undefined;
  if (!q) return null;
  const questions = db.prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position').all(id) as {
    id: number;
    text: string;
    time_limit_s: number;
    base_points: number;
  }[];
  const optStmt = db.prepare('SELECT * FROM options WHERE question_id = ? ORDER BY position');
  return {
    id: q.id,
    ownerId: q.owner_id,
    title: q.title,
    description: q.description,
    questions: questions.map((qq) => ({
      id: qq.id,
      text: qq.text,
      timeLimitS: qq.time_limit_s,
      points: qq.base_points,
      options: (optStmt.all(qq.id) as { id: number; text: string; is_correct: number }[]).map((o) => ({
        id: o.id,
        text: o.text,
        isCorrect: !!o.is_correct,
      })),
    })),
  };
}

function saveQuestions(db: Db, quizId: number, input: QuizInput) {
  db.prepare('DELETE FROM questions WHERE quiz_id = ?').run(quizId);
  const insQ = db.prepare('INSERT INTO questions (quiz_id, position, text, time_limit_s, base_points) VALUES (?,?,?,?,?)');
  const insO = db.prepare('INSERT INTO options (question_id, position, text, is_correct) VALUES (?,?,?,?)');
  input.questions.forEach((q, qi) => {
    const id = Number(insQ.run(quizId, qi, q.text, q.timeLimitS, q.points).lastInsertRowid);
    q.options.forEach((o, oi) => insO.run(id, oi, o.text, o.isCorrect ? 1 : 0));
  });
}

export function registerQuizzes(app: FastifyInstance, { db }: Deps) {
  const parseBody = (body: unknown, reply: FastifyReply): QuizInput | undefined => {
    const r = quizSchema.safeParse(body);
    if (!r.success) {
      reply.code(400).send({ error: 'invalid_input', details: r.error.flatten() });
      return undefined;
    }
    return r.data;
  };
  const owned = (id: number, userId: number) => {
    const q = loadQuiz(db, id);
    return q && q.ownerId === userId ? q : null;
  };

  app.get('/api/quizzes', async (req, reply) => {
    const user = requireUser(req, reply);
    if (!user) return;
    const rows = db
      .prepare(
        `SELECT q.id, q.title, q.description, q.updated_at AS updatedAt,
           (SELECT COUNT(*) FROM questions WHERE quiz_id = q.id) AS questionCount,
           (SELECT COUNT(*) FROM game_sessions WHERE quiz_id = q.id AND ended_at IS NOT NULL) AS gamesPlayed
         FROM quizzes q WHERE q.owner_id = ? ORDER BY q.updated_at DESC, q.id DESC`,
      )
      .all(user.id);
    return { quizzes: rows };
  });

  app.post('/api/quizzes', async (req, reply) => {
    const user = requireUser(req, reply);
    if (!user) return;
    const input = parseBody(req.body, reply);
    if (!input) return;
    const id = db.transaction(() => {
      const qid = Number(
        db.prepare('INSERT INTO quizzes (owner_id, title, description) VALUES (?,?,?)').run(user.id, input.title, input.description)
          .lastInsertRowid,
      );
      saveQuestions(db, qid, input);
      return qid;
    })();
    return reply.code(201).send({ quiz: loadQuiz(db, id) });
  });

  app.get<{ Params: { id: string } }>('/api/quizzes/:id', async (req, reply) => {
    const user = requireUser(req, reply);
    if (!user) return;
    const quiz = owned(Number(req.params.id), user.id);
    if (!quiz) return reply.code(404).send({ error: 'not_found' });
    return { quiz };
  });

  app.put<{ Params: { id: string } }>('/api/quizzes/:id', async (req, reply) => {
    const user = requireUser(req, reply);
    if (!user) return;
    const id = Number(req.params.id);
    if (!owned(id, user.id)) return reply.code(404).send({ error: 'not_found' });
    const input = parseBody(req.body, reply);
    if (!input) return;
    db.transaction(() => {
      db.prepare(`UPDATE quizzes SET title = ?, description = ?, updated_at = datetime('now') WHERE id = ?`).run(
        input.title,
        input.description,
        id,
      );
      saveQuestions(db, id, input);
    })();
    return { quiz: loadQuiz(db, id) };
  });

  app.delete<{ Params: { id: string } }>('/api/quizzes/:id', async (req, reply) => {
    const user = requireUser(req, reply);
    if (!user) return;
    const id = Number(req.params.id);
    if (!owned(id, user.id)) return reply.code(404).send({ error: 'not_found' });
    db.prepare('DELETE FROM quizzes WHERE id = ?').run(id);
    return { ok: true };
  });

  // ---- Ranking history ----
  const sessionSummary = (sessionId: number) => {
    const players = db
      .prepare('SELECT user_id AS userId, alias, avatar_json AS avatar, final_score AS score, final_rank AS rank FROM game_players WHERE session_id = ? ORDER BY final_rank, alias')
      .all(sessionId) as { userId: number; alias: string; avatar: string; score: number; rank: number }[];
    return players.map((p) => ({ ...p, avatar: JSON.parse(p.avatar) }));
  };

  app.get<{ Params: { id: string } }>('/api/quizzes/:id/history', async (req, reply) => {
    const user = requireUser(req, reply);
    if (!user) return;
    const id = Number(req.params.id);
    if (!owned(id, user.id)) return reply.code(404).send({ error: 'not_found' });
    const sessions = db
      .prepare(
        `SELECT id, quiz_title AS quizTitle, pin, started_at AS startedAt, ended_at AS endedAt
         FROM game_sessions WHERE quiz_id = ? AND ended_at IS NOT NULL ORDER BY id DESC`,
      )
      .all(id) as { id: number }[];
    return {
      sessions: sessions.map((s) => {
        const players = sessionSummary(s.id);
        return { ...s, playerCount: players.length, podium: players.slice(0, 3) };
      }),
    };
  });

  app.get<{ Params: { id: string } }>('/api/sessions/:id', async (req, reply) => {
    const user = requireUser(req, reply);
    if (!user) return;
    const id = Number(req.params.id);
    const s = db
      .prepare('SELECT id, quiz_id AS quizId, quiz_title AS quizTitle, host_id AS hostId, started_at AS startedAt, ended_at AS endedAt FROM game_sessions WHERE id = ?')
      .get(id) as { id: number; hostId: number } | undefined;
    if (!s) return reply.code(404).send({ error: 'not_found' });
    const players = sessionSummary(id);
    const isParticipant = players.some((p) => p.userId === user.id);
    if (s.hostId !== user.id && !isParticipant) return reply.code(404).send({ error: 'not_found' });
    const questions = db
      .prepare(
        `SELECT question_position AS position, question_text AS text, COUNT(*) AS answered,
           SUM(correct) AS correctCount, CAST(AVG(response_ms) AS INTEGER) AS avgMs
         FROM game_answers WHERE session_id = ? GROUP BY question_position ORDER BY question_position`,
      )
      .all(id);
    return { session: s, players, questions };
  });

  app.get('/api/me/history', async (req, reply) => {
    const user = requireUser(req, reply);
    if (!user) return;
    const games = db
      .prepare(
        `SELECT s.id AS sessionId, s.quiz_title AS quizTitle, s.ended_at AS endedAt,
           p.final_score AS score, p.final_rank AS rank,
           (SELECT COUNT(*) FROM game_players WHERE session_id = s.id) AS playerCount
         FROM game_players p JOIN game_sessions s ON s.id = p.session_id
         WHERE p.user_id = ? AND s.ended_at IS NOT NULL ORDER BY s.id DESC LIMIT 100`,
      )
      .all(user.id);
    return { games };
  });

  app.get('/api/me/hosted', async (req, reply) => {
    const user = requireUser(req, reply);
    if (!user) return;
    const sessions = db
      .prepare(
        `SELECT id, quiz_id AS quizId, quiz_title AS quizTitle, ended_at AS endedAt,
           (SELECT COUNT(*) FROM game_players WHERE session_id = game_sessions.id) AS playerCount
         FROM game_sessions WHERE host_id = ? AND ended_at IS NOT NULL ORDER BY id DESC LIMIT 100`,
      )
      .all(user.id);
    return { sessions };
  });
}
