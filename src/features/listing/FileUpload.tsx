'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

// Add a file to a listing (a manual, a guide, a size chart). The server reads the type from the bytes and builds the
// key; this only sends the file and shows the server's answer in plain words.
export function FileUpload({ listingId, max, count }: { listingId: string; max: number; count: number }) {
  const router = useRouter();
  const [label, setLabel] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function send(f: File | undefined) {
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) { setMsg({ ok: false, text: 'That file is larger than 15 MB. Choose a smaller one.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/api/upload?kind=file&listing=${listingId}&label=${encodeURIComponent(label || f.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 80))}`, { method: 'POST', body: f, headers: { 'content-type': 'application/octet-stream' } });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (j?.ok) { setMsg({ ok: true, text: 'Added. Renters can download it from the listing page.' }); setLabel(''); router.refresh(); }
      else setMsg({ ok: false, text: j?.message ?? 'The file was not added. Try again.' });
    } catch { setMsg({ ok: false, text: 'The upload did not finish. Check your connection and try again.' }); }
    setBusy(false);
  }
  if (count >= max) return <p className="small muted">This listing holds {max} files, the most it can. Remove one to add another.</p>;
  return (
    <div className="stack">
      <label className="field"><span>File name renters see</span><input type="text" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} /><small>For example: Set-up guide, Size chart.</small></label>
      <label className="field"><span>{busy ? 'Uploading' : 'Choose a file'}</span><input type="file" accept="application/pdf,image/jpeg,image/png" disabled={busy} data-testid="file-input" onChange={(e) => { void send(e.target.files?.[0]); e.target.value = ''; }} /><small>PDF, JPEG or PNG, up to 15 MB.</small></label>
      {msg ? <p className={`note ${msg.ok ? 'ok' : 'bad'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p> : null}
    </div>
  );
}
