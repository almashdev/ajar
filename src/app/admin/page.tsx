import { asStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { when } from '@/lib/format';

// Setup: only what is still open, with the exact place to press. The site ticks a step itself when its key or setting is
// there (the owner_steps job); the finished ones stay behind a tap.
interface Step { code: string; title: string; how: string; done_at: string | null }
export default async function Setup() {
  const steps = await asStaff<Step[]>('admin_read', 'owner_steps');
  const open = steps.filter((s) => !s.done_at), done = steps.filter((s) => s.done_at);
  return (
    <>
      <h1>Setup</h1>
      <p className="muted">{open.length ? `${open.length === 1 ? 'One step' : `${open.length} steps`} only the owner can do. The site works without them; each one turns something on.` : 'Every step is done. The site has all it needs.'}</p>
      <div className="stack">{open.map((s) => <article className="card" key={s.code} data-testid={`step-${s.code}`}><h2 style={{ marginTop: 0 }}>{s.title}</h2><p>{s.how}</p><Do name="owner_step_done" values={{ code: s.code, on: 'true' }} label="Mark done" variant="ghost sm" done="Marked done." /></article>)}</div>
      {done.length ? <details className="act" style={{ marginTop: 18 }}><summary className="btn btn--sm ghost sm">Finished steps ({done.length})</summary>
        <ul className="plain stack">{done.map((s) => <li key={s.code} className="row"><span><strong>{s.title}</strong><br /><span className="small muted">{when(s.done_at!)}</span></span><Do name="owner_step_done" values={{ code: s.code, on: 'false' }} label="Open again" variant="ghost sm" /></li>)}</ul></details> : null}
    </>
  );
}
