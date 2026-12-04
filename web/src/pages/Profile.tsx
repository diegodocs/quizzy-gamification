import { useState, type FormEvent } from 'react';
import { api, errorText, type User } from '../api';
import { useAuth } from '../auth';
import { AvatarBuilder } from '../components/Avatar';

export function Profile() {
  const { user, setUser } = useAuth();
  const [profile, setProfile] = useState({ alias: user!.alias, avatar: user!.avatar });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      const r = await api<{ user: User }>('PATCH', '/api/me', profile);
      setUser(r.user);
      setMsg('Saved! Looking fabulous ✨');
    } catch (e) {
      setErr(errorText(e));
    }
  };

  return (
    <form className="card" onSubmit={save}>
      <h1>Your player</h1>
      <AvatarBuilder {...profile} onChange={setProfile} />
      {msg && <p className="ok">{msg}</p>}
      {err && <p className="error">{err}</p>}
      <button className="btn">Save</button>
    </form>
  );
}
