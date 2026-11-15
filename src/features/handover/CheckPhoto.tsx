'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

// A photo for one checklist item at the pickup or the return, straight from the phone's camera. Checked by the server
// from its bytes; seen only by the two sides of the rental and the team.
export function CheckPhoto({ request, stage, item, label }: { request: string; stage: string; item: number; label: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function send(f: File | undefined) {
    if (!f) return;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/api/upload?kind=handover&request=${request}&stage=${stage}&item=${item}`, { method: 'POST', body: f, headers: { 'content-type': 'application/octet-stream' } });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (j?.ok) router.refresh(); else setMsg(j?.message ?? 'That photo did not upload. Try again.');
    } catch { setMsg('The upload did not finish. Check your connection and try again.'); }
    setBusy(false);
  }
  return (
    <label className="field"><span>{busy ? 'Uploading' : `Add a photo: ${label}`}</span>
      <input type="file" accept="image/jpeg,image/png" capture="environment" disabled={busy} onChange={(e) => { void send(e.target.files?.[0]); e.target.value = ''; }} />
      {msg ? <span className="note bad" role="alert">{msg}</span> : null}</label>
  );
}
