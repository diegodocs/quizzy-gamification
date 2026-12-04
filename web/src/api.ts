export interface Avatar {
  base: string;
  bg: string;
  accessory: string;
}
export interface User {
  id: number;
  email: string;
  alias: string;
  avatar: Avatar;
  emailVerified: boolean;
}
export interface QuizOption {
  id?: number;
  text: string;
  isCorrect: boolean;
}
export interface QuizQuestion {
  id?: number;
  text: string;
  timeLimitS: number;
  points: number;
  options: QuizOption[];
}
export interface Quiz {
  id: number;
  title: string;
  description: string;
  questions: QuizQuestion[];
}
export interface PlayerRow {
  userId: number;
  alias: string;
  avatar: Avatar;
  score: number;
  rank: number;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public details?: unknown,
  ) {
    super(code);
  }
}

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data.details);
  return data as T;
}

export const errorText = (e: unknown): string => {
  if (!(e instanceof ApiError)) return 'Something went wrong. Please try again.';
  const map: Record<string, string> = {
    invalid_credentials: 'Wrong email or password.',
    email_not_verified: 'Please confirm your email first — check your inbox.',
    invalid_or_expired_token: 'This link is invalid or has expired.',
    invalid_input: 'Please check the form fields (password needs 8+ characters).',
    unauthorized: 'Please sign in first.',
    not_found: 'Not found.',
  };
  if (e.status === 429) return 'Too many attempts — wait a minute and try again.';
  return map[e.code] ?? 'Something went wrong. Please try again.';
};
