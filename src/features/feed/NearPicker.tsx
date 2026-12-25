'use client';
import { useId, useRef, useState } from 'react';

// "Near Toronto, change": a town by name (every town of Canada), or the browser's position, asked only after a tap. It is a
// plain form, so it works without JavaScript too; the names appear while typing.
export function NearPicker({ name, me, back }: { name: string; me: boolean; /** the page to come back to; [place] is the chosen town */ back: string }) {
  const [towns, setTowns] = useState<Array<{ id: string; name: string; region: string }>>([]), [says, setSays] = useState('');
  const form = useRef<HTMLFormElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined), list = useId();
  const look = (v: string) => {
    clearTimeout(timer.current);
    if (v.trim().length < 2) { setTowns([]); return; }
    timer.current = setTimeout(() => { fetch(`/api/feed/towns?q=${encodeURIComponent(v)}`).then((r) => r.json()).then((r: typeof towns) => setTowns(r)).catch(() => undefined); }, 180);
  };
  const mine = () => {
    if (!navigator.geolocation) { setSays('This browser does not share a position. Type your town.'); return; }
    setSays('Asking your browser where you are.');
    navigator.geolocation.getCurrentPosition((p) => {
      const f = form.current!; (f.elements.namedItem('at') as HTMLInputElement).value = `${p.coords.latitude.toFixed(2)},${p.coords.longitude.toFixed(2)}`; f.submit();
    }, () => setSays('Your browser did not share a position. Type your town.'), { maximumAge: 600_000, timeout: 10_000 });
  };
  return (
    <details className="near">
      <summary><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10 18s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10z" /><circle cx="10" cy="8" r="2" /></svg><span>{me ? `Near you, by ${name}` : `Near ${name}`}</span><span className="near-ch">Change</span></summary>
      <form ref={form} method="post" action="/api/feed/near" className="near-box">
        <input type="hidden" name="back" value={back} /><input type="hidden" name="at" defaultValue="" />
        <label className="field"><span>Town or city</span><input name="town" autoComplete="off" list={list} maxLength={80} placeholder="Mississauga" onChange={(e) => look(e.target.value)} /></label>
        <datalist id={list}>{towns.map((t) => <option key={t.id} value={`${t.name}, ${t.region}`} />)}</datalist>
        <div className="row"><button className="btn btn--primary btn--sm sm">Show this town</button><button type="button" className="btn btn--ghost btn--sm ghost sm" onClick={mine}>Use my location</button></div>
        <p className="small muted" role="status">{says}</p>
      </form>
    </details>
  );
}
