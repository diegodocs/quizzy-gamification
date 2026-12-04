export interface RankedInput {
  userId: number;
  score: number;
  totalCorrectMs: number;
}

/** Points for a correct answer: full base when instant, down to half the base at the deadline. */
export function computePoints(basePoints: number, responseMs: number, timeLimitMs: number): number {
  const ratio = Math.min(1, Math.max(0, responseMs / timeLimitMs));
  return Math.round(basePoints * (1 - ratio / 2));
}

/** Higher score first; ties broken by lower cumulative response time on correct answers; then userId for stability. */
export function rankPlayers<T extends RankedInput>(players: T[]): (T & { rank: number })[] {
  const sorted = [...players].sort(
    (a, b) => b.score - a.score || a.totalCorrectMs - b.totalCorrectMs || a.userId - b.userId,
  );
  let rank = 0;
  let prev: T | null = null;
  return sorted.map((p, i) => {
    if (!prev || prev.score !== p.score || prev.totalCorrectMs !== p.totalCorrectMs) rank = i + 1;
    prev = p;
    return { ...p, rank };
  });
}
