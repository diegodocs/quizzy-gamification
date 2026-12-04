import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { OPTION_SHAPES, TimerBar, useCountdown } from '../components/Layout';
import { Podium } from '../components/Podium';
import { useGameSocket, type GameState } from '../socket';

const ERR: Record<string, string> = {
  quiz_not_found: 'Quiz not found.',
  quiz_empty: 'This quiz has no questions.',
  game_not_found: 'Game not found — it may have ended.',
};

export function Host() {
  const { pin: pinParam } = useParams();
  const [qs] = useSearchParams();
  const nav = useNavigate();
  const [fatal, setFatal] = useState('');

  const { state, error, skew, emit } = useGameSocket(async (socket) => {
    const res: any = await new Promise((resolve) =>
      pinParam ? socket.emit('host:rejoin', { pin: pinParam }, resolve) : socket.emit('host:create', { quizId: Number(qs.get('quizId')) }, resolve),
    );
    if (!res.ok) return setFatal(ERR[res.error] ?? 'Could not start the game.');
    if (!pinParam) nav(`/host/${res.pin}`, { replace: true });
  });

  if (fatal || error)
    return (
      <div className="card narrow center">
        <h1>😕 {fatal || error}</h1>
        <Link to="/">Back home</Link>
      </div>
    );
  if (!state) return <p className="center">Starting game…</p>;
  return <HostView s={state} skew={skew} emit={emit} />;
}

function HostView({ s, skew, emit }: { s: GameState; skew: number; emit: (e: string, p?: unknown) => Promise<unknown> }) {
  const joinUrl = `${location.origin}/join/${s.pin}`;
  const left = useCountdown(s.question?.endsAt, skew, s.phase === 'question');

  if (s.phase === 'lobby')
    return (
      <div className="host-lobby">
        <div className="join-panel card">
          <p>
            Join at <b>{location.host}</b> with PIN
          </p>
          <div className="pin">{s.pin}</div>
          <QRCodeSVG value={joinUrl} size={220} marginSize={2} />
          <p className="muted">Scan to join — new players sign up in seconds</p>
        </div>
        <div className="players-panel">
          <h2>
            {s.players.length} player{s.players.length === 1 ? '' : 's'} · {s.quizTitle}
          </h2>
          <div className="players">
            {s.players.map((p) => (
              <button key={p.userId} className="player-chip bounce-in" title="Click to remove" onClick={() => emit('host:kick', { userId: p.userId })}>
                <Avatar avatar={p.avatar} size={40} /> {p.alias}
              </button>
            ))}
            {s.players.length === 0 && <p className="muted">Waiting for players…</p>}
          </div>
          <button className="btn big" disabled={s.players.length === 0} onClick={() => emit('host:start')}>
            ▶ Start game
          </button>
        </div>
      </div>
    );

  if (s.phase === 'question' && s.question)
    return (
      <div className="stage">
        <div className="row between">
          <span className="badge">
            {s.questionIndex + 1} / {s.totalQuestions}
          </span>
          <span className="badge">
            {s.answeredCount}/{s.players.length} answered
          </span>
          <button className="btn ghost small" onClick={() => emit('host:skip')}>
            Skip ⏭
          </button>
        </div>
        <h1 className="q-big">{s.question.text}</h1>
        <TimerBar left={left} total={s.question.timeLimitMs} />
        <div className="options">
          {s.question.options.map((o, i) => (
            <div key={o.id} className={`option c${i}`}>
              <span className="shape">{OPTION_SHAPES[i]}</span> {o.text}
            </div>
          ))}
        </div>
      </div>
    );

  if (s.phase === 'reveal' && s.question && s.reveal) {
    const last = s.questionIndex + 1 >= s.totalQuestions;
    const max = Math.max(1, ...Object.values(s.reveal.counts));
    return (
      <div className="stage">
        <h1 className="q-big">{s.question.text}</h1>
        <div className="options reveal">
          {s.question.options.map((o, i) => {
            const correct = s.reveal!.correctOptionIds.includes(o.id);
            const n = s.reveal!.counts[o.id] ?? 0;
            return (
              <div key={o.id} className={`option c${i} ${correct ? 'correct' : 'wrong'}`}>
                <span className="shape">{OPTION_SHAPES[i]}</span> {o.text} {correct && '✓'}
                <div className="bar" style={{ width: `${(n / max) * 100}%` }} />
                <b className="count">{n}</b>
              </div>
            );
          })}
        </div>
        <h2>Leaderboard</h2>
        <ol className="leaderboard">
          {s.reveal.leaderboard.map((p) => (
            <li key={p.userId}>
              <span className="rk">{p.rank}</span> <Avatar avatar={p.avatar} size={36} /> <span className="grow">{p.alias}</span> <b>{p.score.toLocaleString()}</b>
            </li>
          ))}
        </ol>
        <button className="btn big" onClick={() => emit('host:next')}>
          {last ? '🏁 Show podium' : 'Next question ▶'}
        </button>
      </div>
    );
  }

  if (s.phase === 'finished')
    return (
      <div className="stage">
        <Podium podium={s.podium ?? []} />
        <details className="card">
          <summary>Full ranking</summary>
          <ol className="leaderboard">
            {s.leaderboard?.map((p) => (
              <li key={p.userId}>
                <span className="rk">{p.rank}</span> <Avatar avatar={p.avatar} size={36} /> <span className="grow">{p.alias}</span> <b>{p.score.toLocaleString()}</b>
              </li>
            ))}
          </ol>
        </details>
        <div className="row center">
          <Link className="btn" to="/">
            Done
          </Link>
          <Link className="btn ghost" to={`/sessions/${s.sessionId}`}>
            Session details
          </Link>
        </div>
      </div>
    );
  return null;
}

export function Play() {
  const { pin = '' } = useParams();
  const [fatal, setFatal] = useState('');
  const { state, error, skew, emit, kicked } = useGameSocket(async (socket) => {
    const res: any = await new Promise((resolve) => socket.emit('player:join', { pin }, resolve));
    if (!res.ok)
      setFatal(
        ({
          game_not_found: 'No game with that PIN.',
          game_already_started: 'This game has already started.',
          host_cannot_play: 'You are hosting this game — open it from another account to play.',
        } as Record<string, string>)[res.error] ?? 'Could not join.',
      );
  });
  const [sending, setSending] = useState(false);
  const left = useCountdown(state?.question?.endsAt, skew, state?.phase === 'question');
  useEffect(() => setSending(false), [state?.questionIndex]);

  if (fatal || error || kicked)
    return (
      <div className="card narrow center">
        <h1>😕 {kicked ? 'You were removed from the game.' : fatal || error}</h1>
        <Link to="/">Back home</Link>
      </div>
    );
  if (!state) return <p className="center">Joining…</p>;
  const s = state;

  if (s.phase === 'lobby')
    return (
      <div className="card narrow center">
        <h1>You're in! 🎉</h1>
        <p>Waiting for the host to start… {s.players.length} player(s) here.</p>
        <div className="players">
          {s.players.map((p) => (
            <span key={p.userId} className="player-chip">
              <Avatar avatar={p.avatar} size={32} /> {p.alias}
            </span>
          ))}
        </div>
      </div>
    );

  if (s.phase === 'question' && s.question) {
    if (s.you?.answered)
      return (
        <div className="card narrow center">
          <h1>🔒 Answer locked in</h1>
          <p>Waiting for the others…</p>
        </div>
      );
    return (
      <div className="stage">
        <TimerBar left={left} total={s.question.timeLimitMs} />
        <h2 className="center">{s.question.text}</h2>
        <div className="options phone">
          {s.question.options.map((o, i) => (
            <button
              key={o.id}
              className={`option c${i}`}
              disabled={sending}
              onClick={async () => {
                setSending(true);
                const r = await emit('player:answer', { optionId: o.id });
                if (!r.ok) setSending(false);
              }}
            >
              <span className="shape">{OPTION_SHAPES[i]}</span>
              <span className="otext">{o.text}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (s.phase === 'reveal') {
    const r = s.you?.lastResult;
    return (
      <div className={`card narrow center result ${r?.correct ? 'good' : 'bad'}`}>
        <h1>{r?.correct ? '✅ Correct!' : r ? '❌ Not quite' : "⏰ Time's up"}</h1>
        {r?.correct && <p className="plus">+{r.points}</p>}
        <p>
          Score <b>{s.you?.score.toLocaleString()}</b> · Rank <b>#{s.you?.rank}</b>
        </p>
      </div>
    );
  }

  if (s.phase === 'finished')
    return (
      <div className="stage">
        <Podium podium={s.podium ?? []} />
        <div className="card narrow center">
          <h2>
            You finished #{s.you?.rank} with {s.you?.score.toLocaleString()} pts
          </h2>
          <Link className="btn" to="/">
            Home
          </Link>
        </div>
      </div>
    );
  return null;
}
