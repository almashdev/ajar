import { createContext } from 'react';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { createAppUploads, appSender, type AppUploads } from '@almash/kit/native-app/uploads';
import { bugReportFinisher, sendBugForm } from '@almash/kit/native-app/BugReport';
import { readAnswer, Refused, WORDS } from '@almash/kit/uploads';
import type { ActResult } from '@almash/kit/native-app/view';
import type { Answer } from '@almash/kit/native-app/api-core';
import { isPicked } from '@almash/kit/native-app/files-logic';
import { getToken, onToken, upload } from './session';

// The app's upload queue (kit uploads, REQ-112): each photo goes to its page's act by itself with a key made here, and a form
// that needs photos is sent once they are in. The app has one person at a time, a member or a team member: the queue is
// theirs, and nothing goes out under a sign-in it was not started with.
const extra = (Constants.expoConfig?.extra ?? {}) as { apiBase?: string; build?: number };
const BASE = extra.apiBase ?? 'https://ajar.rent/api/m/v1';
const BUILD = { 'x-ajar-build': String(extra.build ?? 1) };
/** The site takes 12 MB a request. */
export const MB = 11;
const WHO = 'ajar.who';
let mine: { token: string; id: string } | null = null;
/** The sign-in this queue belongs to, or an error: the file then waits for its own person. */
async function token(): Promise<string> {
  const t = await getToken();
  if (!t || t !== mine?.token || uploads.user !== mine.id) throw new Error('not signed in as this person');
  return t;
}
const actUrl = (path: string, act: string) => `${BASE}/v${path}?act=${encodeURIComponent(act)}`;

/** A bug report (src/screens/BugReport.tsx), and its pictures below: the website's route on the app's API. */
const BUGS = `${BASE}/bug-report`;
export const sendBug = sendBugForm(BUGS, getToken, () => BUILD);

/** What a waiting form carries: its page, its act and its fields. */
type Save = { path: string; act: string; body: Record<string, unknown> };
export const uploads: AppUploads = createAppUploads({
  senders: {
    // the server puts photos in the order they were picked, whatever arrives first
    act: (job, ctx) => appSender({ url: (a) => actUrl(a.path!, a.act!), getToken: token, headers: () => BUILD })({ ...job, args: { ...job.args, picked: String(job.born) } }, ctx),
    'bug-shot': appSender({ url: BUGS, getToken: token, headers: () => BUILD, field: 'shot' })
  },
  finishers: {
    'bug-report': bugReportFinisher(sendBugForm(BUGS, token, () => BUILD)),
    act: async (args, _files, { key }) => {
      const { path, act, body } = args as Save;
      const r = await fetch(actUrl(path, act), { method: 'POST', headers: { ...BUILD, accept: 'application/json', 'content-type': 'application/json', 'idempotency-key': key, authorization: `Bearer ${await token()}` }, body: JSON.stringify(body) });
      const text = await r.text();
      if (r.status === 401) throw new Refused(WORDS.signIn);
      readAnswer(r.status, text, WORDS);
    }
  }
});

/** Who the site says is signed in with this token. With no answer (`id` undefined) it is the person of last time. */
export async function setPerson(t: string | null, id: string | null | undefined): Promise<void> {
  const who = t ? (id === undefined ? await SecureStore.getItemAsync(WHO).catch(() => null) : id) : null;
  if (t !== (await getToken())) return;   // someone else signed in while the site was asked
  if (id) await SecureStore.setItemAsync(WHO, id).catch(() => undefined);
  mine = t && who ? { token: t, id: who } : null;
  await uploads.setUser(mine?.id ?? null);
  uploads.wake();
}
// signed out here: nothing of this person stays on the phone. A session that ran out, or another sign-in: hidden and stopped
// until the site has said who it is; the same person carries on, and another person's files are deleted.
onToken((t, ended) => { mine = null; SecureStore.deleteItemAsync(WHO).catch(() => undefined); void (t || ended ? uploads.setUser(null) : uploads.signOut()); });

/** The page a photo or a form is on, as the act's address, and how to read that page again. */
export const PageOf = createContext<{ path: string; again: () => void }>({ path: '/', again: () => undefined });

/** A form with one picked file. A form that names its place in the queue (`behind`) is sent behind the person; the others as before. */
export const sendForm = async (url: string, values: Record<string, unknown>): Promise<Answer<ActResult>> => {
  const { behind, ...rest } = values;
  if (typeof behind !== 'string') return upload(url, rest);
  const [path = '', q = ''] = url.replace(/^\/v(?=\/)/, '').split('?');
  const [, file] = Object.entries(rest).find(([, v]) => isPicked(v)) ?? [];
  if (!isPicked(file)) return { ok: false, code: 'bad_request', error: 'Choose a file.' };
  const args = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== file && v !== null && v !== undefined).map(([k, v]) => [k, String(v)]));
  const id = uploads.add({ group: behind, sender: 'act', args: { ...args, path, act: new URLSearchParams(q).get('act') ?? '' }, alone: true, shrink: false, name: file.name, limit: { bytes: MB * 1024 * 1024 }, file: { uri: file.uri, name: file.name, type: file.mime, size: file.size || 1 } });
  return id ? { ok: true, data: { message: 'Sending the file. You can carry on.', reload: false } } : { ok: false, code: 'auth', error: WORDS.signIn };
};
