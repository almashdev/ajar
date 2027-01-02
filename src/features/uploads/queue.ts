'use client';
import { createUploads, formSender, readAnswer, WORDS, type Finisher, type Sender } from '@almash/kit/uploads';
import { bugReportFinisher, bugShotSender } from '@almash/kit/bug-report/queue';

// The two upload queues of this site (kit uploads, 0192): members and the team sign in side by side, so each has its own. A
// file goes to its route by itself with a key made here; a save that needs photos is sent once they are in.
const bytesTo = (path: string): Sender => formSender((args) => `${path}?${new URLSearchParams(args)}`, { raw: true });
const toUpload = (kind: string): Sender => formSender((args) => `/api/upload?${new URLSearchParams({ ...args, kind })}`, { raw: true });
/** The server puts photos in the order they were picked, whatever arrives first. */
const inOrder: Sender = (job, ctx) => toUpload('photo')({ ...job, args: { ...job.args, picked: String(job.born) } }, ctx);
/** With the file's own name: a draft takes its title from it, and a listing's file its name when the lister typed none. */
const named = (kind: string): Sender => (job, ctx) => formSender((args) => `/api/upload?${new URLSearchParams({ ...args, kind })}`, { raw: true, headers: { 'x-file-name': encodeURIComponent(job.name.slice(0, 200)) } })(job, ctx);

/** A form's fields: what a save that waits for its photos sends. */
export type Fields = Array<[string, string]>;
const save: Finisher = async (args, _files, { key }) => {
  const f = new FormData();
  for (const [k, v] of args as Fields) f.append(k, v);
  const r = await fetch('/api/finish', { method: 'POST', body: f, headers: { 'idempotency-key': key }, signal: AbortSignal.timeout(60_000) });
  readAnswer(r.status, await r.text(), WORDS);
};

const QUEUES = {
  member: createUploads({ name: 'ajar', finishers: { save }, senders: { photo: inOrder, draft: named('draft'), file: named('file'), logo: toUpload('logo'), banner: toUpload('banner'), handover: toUpload('handover'), checkin: toUpload('checkin'), id: toUpload('id'), listerdoc: toUpload('listerdoc'), evidence: bytesTo('/api/evidence') } }),
  staff: createUploads({ name: 'ajar-staff', finishers: { 'bug-report': bugReportFinisher() }, senders: { 'bug-shot': bugShotSender(), evidence: bytesTo('/api/evidence'), catalog: bytesTo('/staff/catalog/photo'), receipt: bytesTo('/api/receipt') } })
};
export type Queue = keyof typeof QUEUES;
export const queueOf = (q: Queue) => QUEUES[q];
/** Before every sign-out: nothing of this person stays on the device. Never holds the sign-out up. */
export const forget = (q: Queue): Promise<unknown> => Promise.race([queueOf(q).signOut(), new Promise((r) => setTimeout(r, 1500))]);
