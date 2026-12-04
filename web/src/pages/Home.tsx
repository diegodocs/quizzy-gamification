import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';

interface QuizSummary {
  id: number;
  title: string;
  description: string;
  questionCount: number;
  gamesPlayed: number;
}

function PinForm() {
  const [pin, setPin] = useState('');
  const nav = useNavigate();
  const go = (e: FormEvent) => {
    e.preventDefault();
    if (pin.trim()) nav(`/join/${pin.trim()}`);
  };
  return (
    <form className="pin-form" onSubmit={go}>
      <input inputMode="numeric" placeholder="Game PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} aria-label="Game PIN" />
      <button className="btn">Join</button>
    </form>
  );
}

export function Home() {
  const { user, loading } = useAuth();
  const [quizzes, setQuizzes] = useState<QuizSummary[] | null>(null);
  const nav = useNavigate();

  const load = () => api<{ quizzes: QuizSummary[] }>('GET', '/api/quizzes').then((r) => setQuizzes(r.quizzes));
  useEffect(() => {
    if (user) load();
  }, [user]);

  if (loading) return <p className="center">Loading…</p>;

  if (!user)
    return (
      <div className="hero">
        <h1>Learn. Compete. Celebrate. 🎉</h1>
        <p>Join a live quiz with a PIN or by scanning the QR code on the big screen.</p>
        <PinForm />
        <p className="muted">
          <Link to="/signup">Create a player</Link> or <Link to="/login">sign in</Link> to host your own quizzes.
        </p>
      </div>
    );

  const host = (id: number) => nav(`/host?quizId=${id}`);
  const del = async (q: QuizSummary) => {
    if (!confirm(`Delete "${q.title}"? Past ranking history is kept.`)) return;
    await api('DELETE', `/api/quizzes/${q.id}`);
    load();
  };

  return (
    <div>
      <section className="card">
        <h2>Join a game</h2>
        <PinForm />
      </section>
      <section>
        <div className="row between">
          <h2>My quizzes</h2>
          <Link to="/quizzes/new" className="btn">
            + New quiz
          </Link>
        </div>
        {quizzes?.length === 0 && <p className="muted">No quizzes yet — create your first one!</p>}
        <div className="grid">
          {quizzes?.map((q) => (
            <article key={q.id} className="card quiz-card">
              <h3>{q.title}</h3>
              <p className="muted">
                {q.questionCount} questions · {q.gamesPlayed} games played
              </p>
              <div className="row wrap">
                <button className="btn" onClick={() => host(q.id)}>
                  ▶ Host
                </button>
                <Link className="btn ghost" to={`/quizzes/${q.id}/edit`}>
                  Edit
                </Link>
                <Link className="btn ghost" to={`/quizzes/${q.id}/history`}>
                  🏅 Rankings
                </Link>
                <button className="btn ghost danger" onClick={() => del(q)}>
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
