import { describe, expect, it } from 'vitest';
import { computePoints, rankPlayers } from '../src/scoring.js';

describe('computePoints', () => {
  it('gives full points for an instant answer and half at the deadline', () => {
    expect(computePoints(1000, 0, 20000)).toBe(1000);
    expect(computePoints(1000, 10000, 20000)).toBe(750);
    expect(computePoints(1000, 20000, 20000)).toBe(500);
  });
  it('clamps out-of-range response times', () => {
    expect(computePoints(1000, 99999, 20000)).toBe(500);
    expect(computePoints(1000, -5, 20000)).toBe(1000);
  });
});

describe('rankPlayers', () => {
  it('orders by score, then by lower cumulative correct response time', () => {
    const r = rankPlayers([
      { userId: 1, score: 500, totalCorrectMs: 1000 },
      { userId: 2, score: 900, totalCorrectMs: 9000 },
      { userId: 3, score: 900, totalCorrectMs: 3000 },
    ]);
    expect(r.map((p) => [p.userId, p.rank])).toEqual([
      [3, 1],
      [2, 2],
      [1, 3],
    ]);
  });
  it('shares a rank only for fully identical score and time', () => {
    const r = rankPlayers([
      { userId: 1, score: 100, totalCorrectMs: 500 },
      { userId: 2, score: 100, totalCorrectMs: 500 },
      { userId: 3, score: 50, totalCorrectMs: 100 },
    ]);
    expect(r.map((p) => p.rank)).toEqual([1, 1, 3]);
  });
});
