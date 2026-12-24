'use client';
import { useEffect, useId, useRef, useState } from 'react';

// The private pickup address with suggestions from our own address database. Typing still works by hand: when the
// database has nothing (or is not loaded yet) the field is a plain text field. Choosing a suggestion fills the
// address, the postal code and, when the listing has none, the pickup area.
interface Item { id: string; label: string }
export function AddressField({ listing, value, onType, onPick }: { listing: string; value: string; onType: (v: string) => void; onPick: (r: { pickup_address: string; pickup_postal: string | null; place_id: string | null }) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [at, setAt] = useState(-1);
  const [note, setNote] = useState('');
  const seq = useRef(0), typed = useRef(false); // suggestions follow typing only, never a filled in address
  const id = useId();
  useEffect(() => {
    const q = value.trim();
    if (!typed.current || q.length < 4 || !/^\d/.test(q)) { const t = setTimeout(() => setItems([]), 0); return () => clearTimeout(t); }
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const r = (await fetch(`/api/address?q=${encodeURIComponent(q)}`).then((x) => x.json()).catch(() => ({ items: [] }))) as { items: Item[] };
      if (n === seq.current) { setItems(r.items ?? []); setAt(-1); }
    }, 250);
    return () => clearTimeout(t);
  }, [value]);
  async function pick(it: Item) {
    setItems([]); seq.current++; typed.current = false;
    const r = (await fetch('/api/address', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ listing, address_id: it.id }) }).then((x) => x.json()).catch(() => ({ ok: false }))) as { ok: boolean; message?: string; pickup_address?: string; pickup_postal?: string | null; place_id?: string | null };
    if (!r.ok || !r.pickup_address) { setNote(r.message ?? 'That address could not be used. Type it instead.'); return; }
    setNote('Address filled in.');
    onPick({ pickup_address: r.pickup_address, pickup_postal: r.pickup_postal ?? null, place_id: r.place_id ?? null });
  }
  return (
    <div className="field addr">
      <label htmlFor={id}>Pickup address (private)</label>
      <input id={id} type="text" value={value} maxLength={200} autoComplete="off" role="combobox" aria-expanded={items.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list" data-testid="pickup-address"
        onChange={(e) => { setNote(''); typed.current = true; onType(e.target.value); }}
        onKeyDown={(e) => {
          if (!items.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(items.length - 1, i + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
          else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); void pick(items[at]!); }
          else if (e.key === 'Escape') setItems([]);
        }} />
      <ul id={`${id}-list`} role="listbox" className="addr-list" hidden={!items.length}>
        {items.map((it, i) => <li key={it.id} role="option" aria-selected={i === at}><button type="button" onClick={() => void pick(it)}>{it.label}</button></li>)}
      </ul>
      <small aria-live="polite">{note || 'Start with the street number. Pick a suggestion or type the address in full.'}</small>
    </div>
  );
}
