import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Avatar, PlayerRow } from './api';

export interface GameState {
  pin: string;
  sessionId: number;
  phase: 'lobby' | 'question' | 'reveal' | 'finished';
  role: 'host' | 'player';
  quizTitle: string;
  totalQuestions: number;
  questionIndex: number;
  serverNow: number;
  players: { userId: number; alias: string; avatar: Avatar }[];
  question?: { text: string; timeLimitMs: number; startedAt: number; endsAt: number; options: { id: number; text: string }[] };
  answeredCount?: number;
  reveal?: { correctOptionIds: number[]; counts: Record<number, number>; leaderboard: PlayerRow[] };
  leaderboard?: PlayerRow[];
  podium?: PlayerRow[];
  you?: { score: number; rank: number | null; answered: boolean; selectedOptionId: number | null; lastResult: { correct: boolean; points: number } | null };
}

export function useGameSocket(onConnect: (socket: Socket) => void) {
  const [state, setState] = useState<GameState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kicked, setKicked] = useState(false);
  const [skew, setSkew] = useState(0);
  const socketRef = useRef<Socket | null>(null);
  const cb = useRef(onConnect);
  cb.current = onConnect;

  useEffect(() => {
    const socket = io({ withCredentials: true });
    socketRef.current = socket;
    socket.on('connect', () => cb.current(socket));
    socket.on('connect_error', (e) => setError(e.message));
    socket.on('game:state', (s: GameState) => {
      setSkew(s.serverNow - Date.now());
      setState(s);
    });
    socket.on('game:kicked', () => setKicked(true));
    return () => {
      socket.close();
    };
  }, []);

  const emit = (event: string, payload?: unknown) =>
    new Promise<{ ok: boolean; error?: string }>((resolve) => socketRef.current?.emit(event, payload, resolve));

  return { state, error, setError, kicked, skew, emit };
}
