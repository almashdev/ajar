'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

// Adds a stock photo to a catalog item (Admin and Marketing).
export function StockPhoto({ item }: { item: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function send(f: File | undefined) {
    if (!f) return;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/staff/catalog/photo?item=${item}`, { method: 'POST', body: f, headers: { 'content-type': 'application/octet-stream' } });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (j?.ok) router.refresh(); else setMsg(j?.message ?? 'That photo did not upload. Try again.');
    } catch { setMsg('The upload did not finish. Check your connection and try again.'); }
    setBusy(false);
  }
  return (
    <label className="field"><span>{busy ? 'Uploading' : 'Add a stock photo (JPEG or PNG)'}</span>
      <input type="file" accept="image/jpeg,image/png" disabled={busy} onChange={(e) => { void send(e.target.files?.[0]); e.target.value = ''; }} />
      {msg ? <span className="note bad" role="alert">{msg}</span> : null}</label>
  );
}
