import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, ApiError, type Quiz, type QuizQuestion } from '../api';
import { OPTION_SHAPES } from '../components/Layout';

const blankQuestion = (): QuizQuestion => ({
  text: '',
  timeLimitS: 20,
  points: 1000,
  options: [
    { text: '', isCorrect: true },
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
  ],
});

type Draft = Pick<Quiz, 'title' | 'description' | 'questions'>;

function clean(d: Draft): Draft {
  return {
    ...d,
    questions: d.questions.map((q) => ({
      text: q.text,
      timeLimitS: q.timeLimitS,
      points: q.points,
      options: q.options.filter((o) => o.text.trim()).map((o) => ({ text: o.text, isCorrect: o.isCorrect })),
    })),
  };
}

export function QuizEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const [draft, setDraft] = useState<Draft>({ title: '', description: '', questions: [blankQuestion()] });
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(!!id);

  useEffect(() => {
    if (!id) return;
    api<{ quiz: Quiz }>('GET', `/api/quizzes/${id}`)
      .then((r) => {
        const q = r.quiz;
        // pad to 4 option slots so the editor layout is stable
        setDraft({
          title: q.title,
          description: q.description,
          questions: q.questions.map((qq) => ({
            ...qq,
            options: [...qq.options, ...Array.from({ length: 4 - qq.options.length }, () => ({ text: '', isCorrect: false }))],
          })),
        });
      })
      .catch(() => setErr('Quiz not found'))
      .finally(() => setLoading(false));
  }, [id]);

  const setQ = (i: number, patch: Partial<QuizQuestion>) =>
    setDraft((d) => ({ ...d, questions: d.questions.map((q, qi) => (qi === i ? { ...q, ...patch } : q)) }));
  const setOpt = (qi: number, oi: number, patch: Partial<QuizQuestion['options'][number]>) =>
    setDraft((d) => ({
      ...d,
      questions: d.questions.map((q, i) => (i === qi ? { ...q, options: q.options.map((o, j) => (j === oi ? { ...o, ...patch } : o)) } : q)),
    }));
  const move = (i: number, dir: -1 | 1) =>
    setDraft((d) => {
      const qs = [...d.questions];
      const j = i + dir;
      if (j < 0 || j >= qs.length) return d;
      [qs[i], qs[j]] = [qs[j], qs[i]];
      return { ...d, questions: qs };
    });

  const validate = (): string => {
    if (!draft.title.trim()) return 'Give your quiz a title.';
    for (const [i, q] of draft.questions.entries()) {
      const filled = q.options.filter((o) => o.text.trim());
      if (!q.text.trim()) return `Question ${i + 1} needs text.`;
      if (filled.length < 2) return `Question ${i + 1} needs at least 2 options.`;
      if (!filled.some((o) => o.isCorrect)) return `Question ${i + 1} needs a correct option.`;
    }
    return '';
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const v = validate();
    if (v) return setErr(v);
    setErr('');
    try {
      await api(id ? 'PUT' : 'POST', id ? `/api/quizzes/${id}` : '/api/quizzes', clean(draft));
      nav('/');
    } catch (e) {
      setErr(e instanceof ApiError ? 'Could not save — please review the fields.' : 'Could not save.');
    }
  };

  if (loading) return <p className="center">Loading…</p>;

  return (
    <form onSubmit={save} className="editor">
      <div className="card">
        <h1>{id ? 'Edit quiz' : 'New quiz'}</h1>
        <label>
          Title
          <input value={draft.title} maxLength={100} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        </label>
        <label>
          Description
          <input value={draft.description} maxLength={500} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        </label>
      </div>

      {draft.questions.map((q, qi) => (
        <div className="card question-edit" key={qi}>
          <div className="row between">
            <h3>Question {qi + 1}</h3>
            <div className="row">
              <button type="button" className="btn ghost small" onClick={() => move(qi, -1)} disabled={qi === 0} aria-label="Move up">
                ↑
              </button>
              <button type="button" className="btn ghost small" onClick={() => move(qi, 1)} disabled={qi === draft.questions.length - 1} aria-label="Move down">
                ↓
              </button>
              <button
                type="button"
                className="btn ghost small danger"
                disabled={draft.questions.length === 1}
                onClick={() => setDraft({ ...draft, questions: draft.questions.filter((_, i) => i !== qi) })}
              >
                Remove
              </button>
            </div>
          </div>
          <input className="q-text" placeholder="Type your question" value={q.text} maxLength={300} onChange={(e) => setQ(qi, { text: e.target.value })} />
          <div className="row wrap">
            <label>
              Time limit (s)
              <input type="number" min={5} max={120} value={q.timeLimitS} onChange={(e) => setQ(qi, { timeLimitS: Number(e.target.value) })} />
            </label>
            <label>
              Max points
              <select value={q.points} onChange={(e) => setQ(qi, { points: Number(e.target.value) })}>
                {[500, 1000, 2000].map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="options-edit">
            {q.options.map((o, oi) => (
              <div key={oi} className={`opt-edit c${oi}`}>
                <span className="shape">{OPTION_SHAPES[oi]}</span>
                <input placeholder={`Option ${oi + 1}${oi > 1 ? ' (optional)' : ''}`} value={o.text} maxLength={120} onChange={(e) => setOpt(qi, oi, { text: e.target.value })} />
                <label className="correct" title="Mark as correct">
                  <input type="checkbox" checked={o.isCorrect} onChange={(e) => setOpt(qi, oi, { isCorrect: e.target.checked })} /> ✓
                </label>
              </div>
            ))}
          </div>
        </div>
      ))}

      {err && <p className="error">{err}</p>}
      <div className="row">
        <button type="button" className="btn ghost" onClick={() => setDraft({ ...draft, questions: [...draft.questions, blankQuestion()] })}>
          + Add question
        </button>
        <button className="btn">Save quiz</button>
        <button type="button" className="btn ghost" onClick={() => nav('/')}>
          Cancel
        </button>
      </div>
    </form>
  );
}
