import { useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { Avatar } from './Avatar';

export function Layout() {
  const { user, logout } = useAuth();
  return (
    <>
      <header className="top">
        <Link to="/" className="logo">
          🎉 Quizzy
        </Link>
        <nav>
          {user ? (
            <>
              <Link to="/history">My games</Link>
              <Link to="/profile" className="me">
                <Avatar avatar={user.avatar} size={32} /> {user.alias}
              </Link>
              <button className="btn ghost small" onClick={logout}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link to="/login">Sign in</Link>
              <Link to="/signup" className="btn small">
                Sign up
              </Link>
            </>
          )}
        </nav>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}

export function RequireAuth() {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <p className="center">Loading…</p>;
  if (!user) return <Navigate to={`/signup?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <Outlet />;
}

/** Counts down to a server-side deadline using the server clock offset. */
export function useCountdown(endsAt: number | undefined, skew: number, active: boolean) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!endsAt || !active) return;
    const tick = () => setLeft(Math.max(0, endsAt - (Date.now() + skew)));
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [endsAt, skew, active]);
  return left;
}

export function TimerBar({ left, total }: { left: number; total: number }) {
  return (
    <div className="timer">
      <div className="timer-fill" style={{ width: `${(left / total) * 100}%` }} />
      <span>{Math.ceil(left / 1000)}</span>
    </div>
  );
}

export const OPTION_SHAPES = ['▲', '◆', '●', '■'];
