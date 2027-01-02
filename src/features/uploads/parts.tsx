'use client';
import { DateField } from '@almash/kit/ui/date-field';
import '@almash/kit/uploads/uploads.css';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps } from 'react';
import { useUploads } from '@almash/kit/uploads';
import { MultiPhoto, type MultiPhotoProps } from '@almash/kit/uploads/picker';
import { Form } from '@/features/forms/Form';
import { idSubmit } from '@/server/actions/id';
import { checkinComplete, handoverSave } from '@/server/actions/trust';
import { queueOf, type Fields, type Queue } from './queue';

// The upload parts of the site's pages: many photos at once, sent while the person carries on, and the forms whose save waits
// for its photos (kit uploads, 0192).
type Outbox = ReturnType<typeof queueOf>;
type Job = Outbox['jobs'][number];
const PHOTO_MB = 12;
export const PHOTO_OR_PDF = 'image/*,application/pdf';

/** The queue knows whose it is. False on the server and in the first draw in the browser, also when the tray was faster than the
 *  page: that draw must equal the server's, or a button that was off in the page as sent stays off. */
const useReady = (box: Outbox): boolean => !!useSyncExternalStore((l) => box.on(l), () => box.user, () => null);
/** The kit's picker in the site's look. It opens once the tray has said who is signed in: a file belongs to a person. */
export function Picker(p: MultiPhotoProps) {
  const ready = useReady(p.box);
  return <MultiPhoto maxMb={PHOTO_MB} buttonClass="btn btn--ghost ghost" {...p} group={ready ? p.group : 'none'} disabled={p.disabled || !ready} />;
}
/** Files the route stores for good: nothing waits for them, and the page is read again once they are in. */
export function Files({ queue = 'member', ...p }: Omit<MultiPhotoProps, 'box' | 'alone'> & { queue?: Queue }) {
  return <Picker box={queueOf(queue)} alone {...p} />;
}

/** One picker's share of a group: a check waits for the photos of all its items, and each item shows its own. */
function shareOf(box: Outbox, arg: string, value: string): Outbox {
  const group = (g: string) => box.group(g).filter((j) => j.args[arg] === value);
  const share: Outbox = new Proxy(box, { get: (_, k) => {
    if (k === 'group') return group;
    const v: unknown = Reflect.get(box, k);
    return typeof v === 'function' ? v.bind(k === 'line' || k === 'results' ? share : box) : v;
  } });
  return share;
}
/** Photos that arrived leave the picker once the page shows them; the page is read again when the last one is in. */
function useArrived(box: Outbox, group: string, shown: (j: Job) => boolean) {
  const router = useRouter(), asked = useRef('');
  useEffect(() => {
    const done = box.group(group).filter((j) => j.state === 'done');
    for (const j of done) if (shown(j)) box.remove(j.id);
    const now = done.map((j) => j.id).join();
    if (now && now !== asked.current && !box.group(group).some((j) => j.state === 'waiting' || j.state === 'sending')) { asked.current = now; router.refresh(); }
  });
}
const has = (keys: string[]) => (j: Job) => keys.includes(String(j.result?.key));

/** The photos of a monthly check-in visit. `keys` are those it has. */
export function VisitPhotos({ visit, keys }: { visit: string; keys: string[] }) {
  const box = useUploads(queueOf('member')), group = `checkin:${visit}`;
  useArrived(box, group, has(keys));
  return <Picker box={box} group={group} sender="checkin" args={{ visit }} label="Photos of the item" max={12} already={keys.length} testId="visit-photos" />;
}
/** The photos of a pickup or return check, item by item. */
export function CheckPhotos({ request, stage, items, photos }: { request: string; stage: string; items: Array<{ label: string; photo: boolean }>; photos: Array<{ key: string; item: number }> }) {
  const box = useUploads(queueOf('member')), group = `check:${request}:${stage}`, all = box.group(group);
  useArrived(box, group, has(photos.map((p) => p.key)));
  const shares = useMemo(() => items.map((_, i) => shareOf(queueOf('member'), 'item', String(i))), [items]);
  return (
    <div className="shots">{items.map((it, i) => {
      const have = photos.filter((p) => p.item === i).length, own = all.filter((j) => j.args.item === String(i)).length;
      return <div key={i} className="shot" data-have={have > 0 || undefined}><Picker box={shares[i]!} group={group} sender="handover" args={{ request, stage, item: String(i) }} label={it.label}
        hint={have ? `${have === 1 ? '1 photo' : `${have} photos`} saved` : it.photo ? 'Photo needed' : 'Optional'} max={60} already={photos.length + all.length - own} testId={`check-photo-${i}`} /></div>;
    })}</div>
  );
}

const SAVES = { check: handoverSave, checkin: checkinComplete, id: idSubmit };
interface Need { /** the item of a check */ item?: string; have: number; min: number; /** what to add; a count when left out */ words?: string }
/** The form that finishes a check, a visit or an ID. All photos in: it saves as before. Some on their way: it is sent by itself
 *  once they are in, and the person goes on. The server refuses it without its photos either way. */
export function PhotoForm({ what, group, needs, label, href, go, keep = true, children, ...form }: Omit<ComponentProps<typeof Form>, 'action' | 'keep'> & {
  what: keyof typeof SAVES; group: string; needs: Need[]; /** "Pickup check for AJ-1042" */ label: string; href: string; /** where the person goes on */ go?: string; keep?: boolean;
}) {
  const box = useUploads(queueOf('member')), ready = useReady(box), waits = box.finishes.some((f) => f.group === group && f.state !== 'refused');
  const missing = !ready ? [] : needs.flatMap((n) => {
    const short = n.min - n.have - box.group(group).filter((j) => n.item === undefined || (j.args.item ?? j.args.side) === n.item).length;
    return short > 0 ? [n.words ?? `Add ${short} more photo${short === 1 ? '' : 's'} first.`] : [];
  });
  async function action(fd: FormData) {
    if (!box.unsent(group)) { const r = await SAVES[what](fd); if (r.ok) box.clear(group); return r; }
    if (missing.length) return { ok: false, missing };
    const fields: Fields = [['what', what], ...[...fd].filter((x): x is [string, string] => typeof x[1] === 'string')];
    if (!box.finishWhenSent({ group, kind: 'save', args: fields, label, href, keep })) return { ok: false, message: 'Sign in again, then send this.' };
    return { ok: true, go };
  }
  return (
    <Form action={action} {...form}>{children}
      {!ready ? null : waits ? <p className="note" role="status" data-testid="waits-for-photos">{keep ? 'This is saved when the last photo is in. You can carry on.' : 'We are sending it. You can carry on here: keep this page open until it is in.'}</p>
        : missing.length ? <p className="note">{missing.join(' ')}</p>
        : box.unsent(group) ? <p className="small muted">You can press the button while the photos are still being sent.</p> : null}
    </Form>
  );
}
/** One ID image: held in memory only, never kept on the device. The team alone opens it, through a one-minute link. */
export function IdPhoto({ side, label, done }: { side: 'front' | 'selfie'; label: string; done: boolean }) {
  const box = useUploads(queueOf('member')), share = useMemo(() => shareOf(queueOf('member'), 'side', side), [side]);
  useArrived(share, 'id', () => done);
  return <Picker box={share} group="id" sender="id" args={{ side }} label={label} hint={done ? 'Added. Choose again to replace it.' : 'Sent straight to our team and not kept on this device.'} max={1} keep={false}
    camera={side === 'front'} disabled={box.finishes.some((f) => f.group === 'id' && f.state !== 'refused')} chooseLabel={side === 'front' ? 'Choose a photo' : 'Take or choose a selfie'} testId={`id-${side}`} />;
}
/** Photos and documents for a charge, many at once. What is typed first goes with every file of the pick. */
export function EvidenceUpload({ claim, queue = 'member', kinds }: { claim: string; queue?: Queue; kinds?: Array<[string, string]> }) {
  const [label, setLabel] = useState(''), [kind, setKind] = useState(kinds?.[0]?.[0] ?? 'upload');
  return (
    <div className="stack" data-testid="evidence-upload">
      {kinds ? <label className="field"><span>What it shows</span><select value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label> : null}
      <label className="field"><span>What is in the files (a few words)</span><input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={200} placeholder="Ticket notice, repair invoice, photo of the dent" /></label>
      <Files queue={queue} group={`evidence:${claim}`} sender="evidence" args={{ claim, label, kind, ...(queue === 'staff' ? { as: 'staff' } : {}) }} label="Photos or PDFs" hint="Each one joins the evidence when it has arrived." accept={PHOTO_OR_PDF} max={20} maxMb={15} testId="evidence" />
    </div>
  );
}
/** The receipt of an expense (Finance): one photo or PDF. A new one takes the place of the old. */
export const ReceiptUpload = ({ expense, again }: { expense: string; again: boolean }) => (
  <Files queue="staff" group={`receipt:${expense}`} sender="receipt" args={{ expense }} label={again ? 'Another receipt' : 'Photo or PDF of the receipt'} hint={again ? 'It takes the place of the one above.' : 'It is saved as soon as it has arrived.'} accept={PHOTO_OR_PDF} max={1} maxMb={15} chooseLabel="Choose a file" testId="receipt-file" />
);
/** A document of a lister for our team. What it is and its last day go with the file. */
export function ListerDocUpload({ kinds }: { kinds: Array<[string, string]> }) {
  const [doc, setDoc] = useState(''), [until, setUntil] = useState(''), [note, setNote] = useState('');
  return (
    <div className="stack" data-testid="lister-doc-upload">
      <label className="field"><span>What the document is</span><select value={doc} onChange={(e) => setDoc(e.target.value)}><option value="">Choose</option>{kinds.map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label>
      <label className="field"><span>Last day it is good for (when it has one)</span><DateField value={until} onChange={(e) => setUntil(e.target.value)} /></label>
      <label className="field"><span>Which item it is about (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="The red canoe" /></label>
      {doc ? <Files group="listerdoc" sender="listerdoc" args={{ doc, until, note }} label="The document" hint="A PDF or a clear photo, 10 MB at most. Only our team opens it." accept={PHOTO_OR_PDF} max={5} maxMb={10} chooseLabel="Choose a file" testId="lister-doc" /> : <p className="small muted">Choose what it is, then add the file.</p>}
    </div>
  );
}
