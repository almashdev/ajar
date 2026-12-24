import { actionWords, progressWords, STATE_WORDS, waitsOn, type Track, type Viewer } from '@almash/kit/steps';

// The lister pipeline (0086; kit steps): every step of a listing, its state, whose turn it is and the one thing to do now.
export function ListerSteps({ t, viewer }: { t: Track; viewer: Viewer }) {
  const cur = t.stages.find((s) => s.state === 'current');
  const action = actionWords(cur, viewer);
  return (
    <div className="lister-steps" data-testid="lister-steps">
      <p><strong>{waitsOn(t.actor, viewer, 'Ajar')}</strong>. {progressWords(t)}{cur && t.days_in_stage > 0 ? `, ${t.days_in_stage} day${t.days_in_stage === 1 ? '' : 's'} at this step` : ''}.</p>
      {action ? <p className="note">{action}{cur?.where ? `. Where: ${cur.where}` : ''}.</p> : null}
      {cur && cur.blockers.length ? <ul className="todo">{cur.blockers.map((b) => <li key={b}>{b}</li>)}</ul> : null}
      <ol className="steps-list">{t.stages.map((s) => <li key={s.code} data-state={s.state}><strong>{s.label}</strong> <span className="muted">{STATE_WORDS[s.state]}{s.override ? ` (${s.override.note})` : ''}</span></li>)}</ol>
    </div>
  );
}
