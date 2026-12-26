import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { createContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { cleanContact, GATE_DAYS, reachable, type GateRules, type GateWords } from '@almash/kit/leads';
import { getToken, views } from './session';

// Unsent forms and the phone box in the app (almash REQ-123): the kit's rules, over the contact page's acts
// (src/server/mobile-views/public/forms.ts). The mark is random and says nothing about the person.
/** The page a form or gallery is on (src/ViewScreen.tsx). */
export const PagePath = createContext<string | undefined>(undefined);
const MARK = 'ajar.lead.mark', PASS = 'ajar.box';
let mark: Promise<string> | undefined, box: Promise<Box | null> | undefined, skipped = false;
const myMark = () => (mark ??= (async () => { const have = await SecureStore.getItemAsync(MARK); if (have) return have; const v = Crypto.randomUUID(); await SecureStore.setItemAsync(MARK, v); return v; })());
const send = async (body: Record<string, unknown>) => views.post('/contact?act=lead', { mark: await myMark(), ...body });

export type Box = { pass: boolean; rules: GateRules; words: GateWords };
/** The rules of the box, or null when this phone is not asked: signed in, answered in the last 90 days, skipped, or no answer. */
export function useBox(on: boolean): Box | null {
  const [b, setB] = useState<Box | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    void (async () => {
      if (skipped || (await getToken()) || Number(await SecureStore.getItemAsync(PASS)) > Date.now()) return;
      const got = await (box ??= views.post<Box>('/contact?act=box').then((r) => (r.ok && r.data.rules ? r.data : null)));
      if (!got) box = undefined;
      if (live && got && !got.pass && !skipped) setB(got);
    })().catch(() => undefined);
    return () => { live = false; };
  }, [on]);
  return b;
}
export const boxCount = (e: 'shown' | 'skipped' | 'closed') => { if (e === 'skipped') skipped = true; void send({ op: 'count', e, kind: 'photos' }).catch(() => undefined); };
/** A message when the number was refused, else null. */
export async function boxPhone(phone: string, offers: boolean, about?: string): Promise<string | null> {
  const r = await send({ op: 'phone', kind: 'photos', phone, offers, about });
  if (!r.ok) return r.error;
  skipped = true; await SecureStore.setItemAsync(PASS, String(Date.now() + GATE_DAYS * 86_400_000));
  return null;
}

/** The screen of one item stayed in front for 90 seconds (kit supplier-leads): a phone we can already reach becomes a lead.
 *  Time behind another app does not count. */
export function useLook(path: string): void {
  useEffect(() => {
    if (!/^\/(request|listing)\/[^/]+$/.test(path)) return;
    let left = 90_000, since = 0, t: ReturnType<typeof setTimeout> | undefined, done = false;
    const look = async () => { done = true; if ((await SecureStore.getItemAsync(MARK)) || (await getToken())) await send({ op: 'look', about: path }); };
    const start = () => { if (!done && t === undefined) { since = Date.now(); t = setTimeout(() => void look().catch(() => undefined), Math.max(0, left)); } };
    const stop = () => { if (t !== undefined) { clearTimeout(t); t = undefined; left -= Date.now() - since; } };
    if (AppState.currentState === 'active') start();
    const s = AppState.addEventListener('change', (a) => (a === 'active' ? start() : stop()));
    return () => { stop(); s.remove(); };
  }, [path]);
}

const last = new Map<string, string>();
/** A field was left: a complete name, email or number is kept, nothing else that was typed. */
export function typed(form: string, v: Record<string, unknown>, about: string | undefined, started: boolean): void {
  const c = cleanContact(v), key = JSON.stringify(c);
  if ((!started && !reachable(c)) || last.get(form) === key) return;
  last.set(form, key); void send({ op: 'typed', form, about, ...c }).catch(() => undefined);
}
export function sent(form: string): void { last.delete(form); void send({ op: 'sent', form }).catch(() => undefined); }
