'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

// Add a photo or a PDF to a charge's evidence. The server reads the type from the file's bytes and decides who may add.
export function EvidenceUpload({ claim, staff = false, kinds }: { claim: string; staff?: boolean; kinds?: Array<[string, string]> }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState(kinds?.[0]?.[0] ?? 'upload');
  async function send(f: File | undefined) {
    if (!f) return;
    setBusy(true); setMsg(null);
    try {
      const q = new URLSearchParams({ claim, label, kind, ...(staff ? { as: 'staff' } : {}) });
      const res = await fetch(`/api/evidence?${q.toString()}`, { method: 'POST', body: f, headers: { 'content-type': 'application/octet-stream' } });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (j?.ok) { setMsg({ ok: true, text: 'Added to the evidence.' }); setLabel(''); router.refresh(); } else setMsg({ ok: false, text: j?.message ?? 'That file did not upload. Try again.' });
    } catch { setMsg({ ok: false, text: 'The upload did not finish. Check your connection and try again.' }); }
    setBusy(false);
  }
  return (
    <div className="stack" data-testid="evidence-upload">
      {kinds ? <label className="field"><span>What it shows</span><select value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label> : null}
      <label className="field"><span>What is in the file (a few words)</span><input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={200} placeholder="Ticket notice, repair invoice, photo of the dent" /></label>
      <label className="field"><span>{busy ? 'Uploading' : 'Add a photo or a PDF'}</span>
        <input type="file" accept="image/jpeg,image/png,application/pdf" disabled={busy} aria-busy={busy} onChange={(e) => { void send(e.target.files?.[0]); e.target.value = ''; }} /></label>
      {msg ? <p className={`note ${msg.ok ? 'ok' : 'bad'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p> : null}
    </div>
  );
}
