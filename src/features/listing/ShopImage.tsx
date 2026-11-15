'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

// The shop's logo or banner: a JPEG or PNG, checked by the server from its bytes.
export function ShopImage({ kind }: { kind: 'logo' | 'banner' }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function send(f: File | undefined) {
    if (!f) return;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/api/upload?kind=${kind}`, { method: 'POST', body: f, headers: { 'content-type': 'application/octet-stream' } });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (j?.ok) router.refresh(); else setMsg(j?.message ?? 'That did not upload. Try again.');
    } catch { setMsg('The upload did not finish. Check your connection and try again.'); }
    setBusy(false);
  }
  return (
    <label className="field"><span>{busy ? 'Uploading' : kind === 'logo' ? 'Change the logo' : 'Change the banner'}</span>
      <input type="file" accept="image/jpeg,image/png" disabled={busy} onChange={(e) => { void send(e.target.files?.[0]); e.target.value = ''; }} />
      <small>{kind === 'logo' ? 'A square JPEG or PNG works best.' : 'A wide JPEG or PNG, about four times as wide as it is tall.'}</small>
      {msg ? <span className="note bad" role="alert">{msg}</span> : null}</label>
  );
}
