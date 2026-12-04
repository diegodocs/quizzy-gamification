import { useEffect, useState } from 'react';
import type { PlayerRow } from '../api';
import { Avatar } from './Avatar';

const COLORS = ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#da77f2', '#f783ac'];

function Confetti() {
  const [pieces] = useState(() =>
    Array.from({ length: 80 }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 2.5,
      dur: 2.5 + Math.random() * 2.5,
      color: COLORS[i % COLORS.length],
      rot: Math.random() * 360,
    })),
  );
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          style={{ left: `${p.left}%`, background: p.color, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, transform: `rotate(${p.rot}deg)` }}
        />
      ))}
    </div>
  );
}

/** Top-3 reveal: 3rd place rises first, then 2nd, then the winner with confetti. */
export function Podium({ podium }: { podium: PlayerRow[] }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const ids = [setTimeout(() => setStep(1), 600), setTimeout(() => setStep(2), 2200), setTimeout(() => setStep(3), 3800)];
    return () => ids.forEach(clearTimeout);
  }, []);

  const byRank = (r: number) => podium.find((p) => p.rank === r);
  // visual order left→right: 2nd, 1st, 3rd
  const slots: { rank: number; revealAt: number }[] = [
    { rank: 2, revealAt: 2 },
    { rank: 1, revealAt: 3 },
    { rank: 3, revealAt: 1 },
  ];
  return (
    <div className="podium-wrap">
      {step >= 3 && <Confetti />}
      <h1 className="podium-title">{step >= 3 ? '🏆 Winner! 🏆' : '🥁 And the top 3 are…'}</h1>
      <div className="podium">
        {slots.map(({ rank, revealAt }) => {
          const p = byRank(rank);
          const shown = step >= revealAt;
          return (
            <div key={rank} className={`slot slot-${rank}`}>
              {p && shown && (
                <div className="who bounce-in">
                  <Avatar avatar={p.avatar} size={rank === 1 ? 110 : 84} />
                  <div className="name">{p.alias}</div>
                  <div className="pts">{p.score.toLocaleString()} pts</div>
                </div>
              )}
              <div className={`block ${shown ? 'risen' : ''}`}>
                <span>{rank === 1 ? '🥇' : rank === 2 ? '🥈' : '🥉'}</span>
                {rank}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
