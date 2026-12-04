import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, type Avatar as AvatarT } from '../api';
import { Avatar } from '../components/Avatar';

interface Row {
  userId: number;
  alias: string;
  avatar: AvatarT;
  score: number;
  rank: number;
}
const medal = (r: number) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : `#${r}`);
const when = (s: string | null) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString() : '');

export function QuizHistory() {
  const { id } = useParams();
  const [sessions, setSessions] = useState<any[] | null>(null);
  useEffect(() => {
    api('GET', `/api/quizzes/${id}/history`).then((r) => setSessions(r.sessions));
  }, [id]);
  if (!sessions) return <p className="center">Loading…</p>;
  return (
    <div>
      <h1>🏅 Ranking history</h1>
      {sessions.length === 0 && <p className="muted">No finished games yet.</p>}
      {sessions.map((s) => (
        <Link key={s.id} to={`/sessions/${s.id}`} className="card hist-row">
          <div>
            <b>{when(s.endedAt)}</b>
            <div className="muted">{s.playerCount} players</div>
          </div>
          <div className="mini-podium">
            {s.podium.map((p: Row) => (
              <span key={p.userId} title={`${p.alias}: ${p.score}`}>
                {medal(p.rank)} <Avatar avatar={p.avatar} size={28} /> {p.alias}
              </span>
            ))}
          </div>
        </Link>
      ))}
    </div>
  );
}

export function SessionDetail() {
  const { id } = useParams();
  const [data, setData] = useState<any>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    api('GET', `/api/sessions/${id}`).then(setData).catch(() => setMissing(true));
  }, [id]);
  if (missing) return <p className="center">Session not found.</p>;
  if (!data) return <p className="center">Loading…</p>;
  return (
    <div>
      <h1>{data.session.quizTitle}</h1>
      <p className="muted">{when(data.session.endedAt)}</p>
      <h2>Final ranking</h2>
      <ol className="leaderboard card">
        {data.players.map((p: Row) => (
          <li key={p.userId}>
            <span className="rk">{medal(p.rank)}</span> <Avatar avatar={p.avatar} size={36} /> <span className="grow">{p.alias}</span> <b>{p.score.toLocaleString()}</b>
          </li>
        ))}
      </ol>
      <h2>Questions</h2>
      <table className="card">
        <thead>
          <tr>
            <th>#</th>
            <th>Question</th>
            <th>Correct</th>
            <th>Avg time</th>
          </tr>
        </thead>
        <tbody>
          {data.questions.map((q: any) => (
            <tr key={q.position}>
              <td>{q.position + 1}</td>
              <td>{q.text}</td>
              <td>
                {q.correctCount}/{q.answered}
              </td>
              <td>{((q.avgMs ?? 0) / 1000).toFixed(1)}s</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MyHistory() {
  const [games, setGames] = useState<any[] | null>(null);
  const [hosted, setHosted] = useState<any[]>([]);
  useEffect(() => {
    api('GET', '/api/me/history').then((r) => setGames(r.games));
    api('GET', '/api/me/hosted').then((r) => setHosted(r.sessions));
  }, []);
  if (!games) return <p className="center">Loading…</p>;
  return (
    <div>
      <h1>My games</h1>
      {games.length === 0 && <p className="muted">You haven't played yet. Scan a QR code to join!</p>}
      {games.map((g) => (
        <Link key={g.sessionId} to={`/sessions/${g.sessionId}`} className="card hist-row">
          <div>
            <b>{g.quizTitle}</b>
            <div className="muted">{when(g.endedAt)}</div>
          </div>
          <div>
            {medal(g.rank)} of {g.playerCount} · {g.score.toLocaleString()} pts
          </div>
        </Link>
      ))}
      {hosted.length > 0 && <h2>Hosted by me</h2>}
      {hosted.map((g) => (
        <Link key={g.id} to={`/sessions/${g.id}`} className="card hist-row">
          <div>
            <b>{g.quizTitle}</b>
            <div className="muted">{when(g.endedAt)}</div>
          </div>
          <div>{g.playerCount} players</div>
        </Link>
      ))}
    </div>
  );
}
