import { asStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

interface Step { code: string; title: string; how: string; done_at: string | null }
export default async function Setup() {
  const steps = await asStaff<Step[]>('admin_read', 'owner_steps');
  return (
    <>
      <h1>Setup</h1>
      <p className="muted">Steps only the owner can do. Everything else is already set with sensible defaults.</p>
      <Table head={['Step', 'How', 'State', '']} rows={steps.map((s) => [s.title, <span key="h" className="small">{s.how}</span>, s.done_at ? `Done ${when(s.done_at)}` : 'Open',
        <Do key="d" name="owner_step_done" values={{ code: s.code, on: s.done_at ? 'false' : 'true' }} label={s.done_at ? 'Reopen' : 'Mark done'} variant="ghost sm" />])} />
    </>
  );
}
