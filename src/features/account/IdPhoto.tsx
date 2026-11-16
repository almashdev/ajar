'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

// One ID image (the ID itself, or a selfie holding it) straight from the phone's camera or a file. The server checks
// the bytes and keeps it apart from every other file: only the team opens it, through a one-minute link.
export function IdPhoto({ side, label, done }: { side: 'front' | 'selfie'; label: string; done: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function send(f: File | undefined) {
    if (!f) return;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/api/upload?kind=id&side=${side}`, { method: 'POST', body: f, headers: { 'content-type': 'application/octet-stream' } });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (j?.ok) router.refresh(); else setMsg(j?.message ?? 'That photo did not upload. Try again.');
    } catch { setMsg('The upload did not finish. Check your connection and try again.'); }
    setBusy(false);
  }
  return (
    <label className="field" data-testid={`id-${side}`}><span>{busy ? 'Uploading' : `${label}${done ? ' (added; choose again to replace it)' : ''}`}</span>
      <input type="file" accept="image/jpeg,image/png" capture={side === 'selfie' ? 'user' : 'environment'} disabled={busy} onChange={(e) => { void send(e.target.files?.[0]); e.target.value = ''; }} />
      {msg ? <span className="note bad" role="alert">{msg}</span> : null}</label>
  );
}
