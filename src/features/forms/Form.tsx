'use client';
import { useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Said } from '@almash/kit/ui/said';
import { showPill } from '@almash/kit/ui/pill';
import { KeepForm, forgetKept } from '@almash/kit/forms/keep';
import { CaptureForm, captureSent } from '@almash/kit/leads/capture';

// A field's own name, as the person reads it above or beside the box.
function labelOf(el: HTMLInputElement): string {
  const label = el.labels?.[0];
  const words = label?.querySelector(':scope > span')?.textContent || label?.textContent || el.getAttribute('aria-label') || el.placeholder || el.name;
  return words.replace(/\s+/g, ' ').trim();
}

// One form behaviour for the whole site: send to a server action, keep what was typed, show the answer in plain
// words beside the send button, and list what is missing.
export type Result = { ok: boolean; message?: string; go?: string; missing?: string[] };
export function Form({ action, children, submit, className = 'form', busyText = 'Sending', variant = '', confirm, testId, signal, guide, keep, capture, about, started, submitClass }: {
  action: (fd: FormData) => Promise<Result>; children?: React.ReactNode; submit: string; className?: string; busyText?: string; variant?: string; confirm?: string; testId?: string; /** the visitor signal sent when the form is first touched */ signal?: string; /** Guide me: the submit button's data-guide name */ guide?: string; /** a public form's name: what was typed stays in the visitor's browser for a day */ keep?: string;
  /** its name in features/leads/names.ts: a contact typed here and not sent becomes a lead */ capture?: string; /** the page it is about, when that is not this one */ about?: string; /** a form with no contact fields */ started?: boolean; /** on the element around the send button */ submitClass?: string;
}) {
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [need, setNeed] = useState<string[]>([]); // what the browser would not send, listed beside the button
  const router = useRouter();
  const portal = /^\/(staff|admin|account)(\/|$)/.test(usePathname() ?? ''); // a public form keeps its answer on the page
  const ref = useRef<HTMLFormElement>(null);
  const invalid = () => setNeed([...new Set(Array.from(ref.current?.querySelectorAll<HTMLInputElement>('input:invalid, select:invalid, textarea:invalid') ?? [], labelOf))]);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true); setRes(null); setNeed([]);
    let r: Result;
    try { r = await action(new FormData(e.currentTarget)); } catch { r = { ok: false, message: 'That did not work. Check your connection and try again.' }; }
    setBusy(false);
    if (r.ok && keep) forgetKept(keep);
    if (r.ok && capture && !r.go?.startsWith('/sign-in')) captureSent(capture);
    if (r.ok && r.go && /^https:\/\//.test(r.go)) { window.location.assign(r.go); return; }
    // this form is gone on the page it leads to, so its answer goes to the pill
    if (r.ok && r.go && r.message && portal) showPill({ message: r.message });
    if (r.ok && r.go) { router.push(r.go); router.refresh(); return; }
    setRes(r);
    if (r.ok) router.refresh();
  }
  return (
    <form ref={ref} className={className} onSubmit={onSubmit} onInvalidCapture={invalid} onChange={need.length ? invalid : undefined} data-testid={testId} data-signal={signal} noValidate={false}>
      {keep ? <KeepForm name={keep} /> : null}
      {capture ? <CaptureForm form={capture} about={about} started={started} /> : null}
      {children}
      {res?.message && res.ok && portal ? <Said text={res.message} at={res} className="note ok" /> : res?.message ? <p className={`note ${res.ok ? 'ok' : 'bad'}`} role={res.ok ? 'status' : 'alert'}>{res.message}</p> : null}
      {res?.missing?.length ? <div className="note bad" role="alert"><strong>Still needed:</strong><ul className="missing">{res.missing.map((m) => <li key={m}>{m}</li>)}</ul></div> : null}
      {need.length ? <div className="note bad" role="alert" data-testid="form-needs"><strong>Still needed:</strong><ul className="missing">{need.map((m) => <li key={m}>{m}</li>)}</ul></div> : null}
      <div className={submitClass}><button className={`btn btn--primary ${variant}${res?.ok ? ' done-flash' : ''}`} data-guide={guide} disabled={busy} title={busy ? 'One moment: this is still working.' : undefined} aria-busy={busy}>{busy ? busyText : submit}</button></div>
    </form>
  );
}
