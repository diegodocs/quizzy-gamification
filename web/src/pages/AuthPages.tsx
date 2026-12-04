import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError, errorText, type Avatar as AvatarT, type User } from '../api';
import { useAuth } from '../auth';
import { AvatarBuilder } from '../components/Avatar';
import { randomAlias, randomAvatar } from '../fun';

const safeNext = (n: string | null) => (n && n.startsWith('/') && !n.startsWith('//') ? n : '/');

export function Login() {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const { setUser } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [unverified, setUnverified] = useState(false);
  const [info, setInfo] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    setUnverified(false);
    try {
      const r = await api<{ user: User }>('POST', '/api/auth/login', { email, password });
      setUser(r.user);
      nav(next, { replace: true });
    } catch (e) {
      setUnverified(e instanceof ApiError && e.code === 'email_not_verified');
      setErr(errorText(e));
    }
  };
  const resend = async () => {
    await api('POST', '/api/auth/resend', { email, next });
    setInfo('Confirmation email sent (if the account exists).');
  };

  return (
    <form className="card narrow" onSubmit={submit}>
      <h1>Welcome back 👋</h1>
      <label>
        Email
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      </label>
      <label>
        Password
        <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      </label>
      {err && <p className="error">{err}</p>}
      {unverified && (
        <button type="button" className="btn ghost" onClick={resend}>
          Resend confirmation email
        </button>
      )}
      {info && <p className="ok">{info}</p>}
      <button className="btn">Sign in</button>
      <p className="muted">
        <Link to="/forgot">Forgot password?</Link> · <Link to={`/signup?next=${encodeURIComponent(next)}`}>Create account</Link>
      </p>
    </form>
  );
}

export function Signup() {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [profile, setProfile] = useState<{ alias: string; avatar: AvatarT }>(() => ({ alias: randomAlias(), avatar: randomAvatar() }));
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);
  const joining = next.startsWith('/join/');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await api('POST', '/api/auth/signup', { email, password, ...profile, next });
      setSent(true);
    } catch (e) {
      setErr(errorText(e));
    }
  };

  if (sent)
    return (
      <div className="card narrow center">
        <h1>📬 Check your inbox</h1>
        <p>
          We sent a confirmation link to <b>{email}</b>.{joining && ' Click it and you will land straight in the game lobby.'}
        </p>
        <Link to={`/login?next=${encodeURIComponent(next)}`}>Already confirmed? Sign in</Link>
      </div>
    );

  return (
    <form className="card" onSubmit={submit}>
      <h1>{joining ? 'Almost in! Create your player 🚀' : 'Create your player 🚀'}</h1>
      <AvatarBuilder alias={profile.alias} avatar={profile.avatar} onChange={setProfile} />
      <label>
        Email
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      </label>
      <label>
        Password (8+ characters)
        <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      </label>
      {err && <p className="error">{err}</p>}
      <button className="btn">Sign up</button>
      <p className="muted">
        Have an account? <Link to={`/login?next=${encodeURIComponent(next)}`}>Sign in</Link>
      </p>
    </form>
  );
}

export function Verify() {
  const [params] = useSearchParams();
  const { setUser } = useAuth();
  const nav = useNavigate();
  const [state, setState] = useState<'working' | 'error'>('working');
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return; // tokens are single-use; guard against StrictMode double effects
    ran.current = true;
    api<{ user: User; next: string | null }>('POST', '/api/auth/verify', { token: params.get('token') ?? '' })
      .then((r) => {
        setUser(r.user);
        nav(safeNext(r.next), { replace: true });
      })
      .catch(() => setState('error'));
  }, []);

  return (
    <div className="card narrow center">
      {state === 'working' ? <h1>Confirming your email…</h1> : <><h1>😕 Link expired</h1><p>This link is invalid or already used.</p><Link to="/login">Go to sign in</Link></>}
    </div>
  );
}

export function Forgot() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await api('POST', '/api/auth/forgot', { email }).catch(() => {});
    setSent(true);
  };
  if (sent)
    return (
      <div className="card narrow center">
        <h1>📬 Check your inbox</h1>
        <p>If an account exists for {email}, a reset link is on its way.</p>
      </div>
    );
  return (
    <form className="card narrow" onSubmit={submit}>
      <h1>Forgot password?</h1>
      <label>
        Email
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <button className="btn">Send reset link</button>
    </form>
  );
}

export function Reset() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('POST', '/api/auth/reset', { token: params.get('token') ?? '', password });
      setDone(true);
      setTimeout(() => nav('/login'), 1500);
    } catch (e) {
      setErr(errorText(e));
    }
  };
  if (done)
    return (
      <div className="card narrow center">
        <h1>✅ Password updated</h1>
        <p>Redirecting to sign in…</p>
      </div>
    );
  return (
    <form className="card narrow" onSubmit={submit}>
      <h1>Choose a new password</h1>
      <label>
        New password (8+ characters)
        <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      </label>
      {err && <p className="error">{err}</p>}
      <button className="btn">Update password</button>
    </form>
  );
}
