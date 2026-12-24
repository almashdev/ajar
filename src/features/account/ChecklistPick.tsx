'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { listingChecklist } from '@/server/actions/trust';

// One listing's checklist: choosing saves it, so there is no Save button on every row.
export function ChecklistPick({ id, title, uses, value, options }: { id: string; title: string; uses: string; value: string; options: Array<[string, string]> }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, go] = useTransition();
  const router = useRouter();
  const pick = (v: string) => go(async () => {
    const fd = new FormData(); fd.set('listing_id', id); fd.set('checklist_id', v);
    const r = await listingChecklist(fd).catch(() => ({ ok: false, message: 'That did not save. Check your connection and choose again.' }));
    setMsg({ ok: r.ok, text: r.ok ? 'Saved' : r.message ?? 'That did not save.' });
    if (r.ok) router.refresh();
  });
  return (
    <li><label className="field"><span>{title}</span><select name="checklist_id" defaultValue={value} disabled={busy} onChange={(e) => pick(e.target.value)}><option value="">Pick by category</option>{options.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      <small className={msg && !msg.ok ? 'bad' : 'muted'} role="status">{busy ? 'Saving' : msg?.text ?? `Uses ${uses}`}</small></li>
  );
}
