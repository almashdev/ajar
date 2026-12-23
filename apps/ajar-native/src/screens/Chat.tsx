import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import Constants from 'expo-constants';
import { Button, Card, Field, Note, P, Screen } from '../ui';
import { space } from '../theme';

// The website's live chat as a screen: the same /api/chat requests; the conversation's secret is kept on this phone.
type Msg = { id: number; sender: 'visitor' | 'ai' | 'staff' | 'system'; body: string; staff?: string | null };
type Answer = { ok: boolean; error?: string; status?: string; token?: string; has_contact?: boolean; messages?: Msg[] };
const KEY = 'ajar.chat', VID = 'ajar.chat.vid';
const extra = (Constants.expoConfig?.extra ?? {}) as { apiBase?: string };
const URL_CHAT = (extra.apiBase ?? 'https://ajar.rent/api/m/v1').replace(/\/m\/v1$/, '/chat');
const post = async (body: Record<string, unknown>): Promise<Answer> => {
  try { return (await (await fetch(URL_CHAT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()) as Answer; }
  catch { return { ok: false, error: 'offline' }; }
};
const vid = async () => {
  let v = await SecureStore.getItemAsync(VID);
  if (!v) { v = randomUUID(); await SecureStore.setItemAsync(VID, v); }
  return v;
};

export function Chat(_: { path?: string }) {
  const [token, setToken] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [contact, setContact] = useState('');
  const [hasContact, setHasContact] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const last = useRef(0);
  const list = useRef<ScrollView>(null);

  const merge = useCallback((a: Answer) => {
    if (!a.ok) { if (a.error === 'not_found') { void SecureStore.deleteItemAsync(KEY); setToken(null); setMsgs([]); last.current = 0; } return; }
    if (a.has_contact !== undefined) setHasContact(a.has_contact);
    const fresh = (a.messages ?? []).filter((m) => m.id > last.current);
    if (!fresh.length) return;
    last.current = Math.max(...fresh.map((m) => m.id));
    setMsgs((cur) => [...cur, ...fresh]);
  }, []);
  useEffect(() => { SecureStore.getItemAsync(KEY).then((t) => t && setToken(t)); }, []);
  useEffect(() => {
    if (!token) return;
    const tick = () => post({ action: 'poll', token, after: last.current }).then(merge);
    void tick();
    const t = setInterval(tick, 4000);
    return () => clearInterval(t);
  }, [token, merge]);

  const ensure = async (): Promise<string | null> => {
    if (token) return token;
    const a = await post({ action: 'open', vid: await vid(), page: '/app', greet: true });
    if (!a.ok || !a.token) return null;
    await SecureStore.setItemAsync(KEY, a.token);
    setToken(a.token); merge(a);
    return a.token;
  };
  const act = async (body: Record<string, unknown>, done?: () => void) => {
    setBusy(true); setError('');
    const t = await ensure();
    const a = t ? await post({ ...body, token: t, after: last.current }) : null;
    setBusy(false);
    if (!a?.ok) return setError(a?.error === 'rate' ? 'That is a lot of messages. Wait a few minutes.' : 'Chat is not available right now. Please try again.');
    merge(a); done?.();
  };

  return (
    <Screen>
      <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={{ gap: space.s }} onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}>
        {msgs.length === 0 ? <P quiet>Ask how renting works or about an item, or ask for a person.</P> : null}
        {msgs.map((m) => <Card key={m.id}><P quiet>{m.sender === 'visitor' ? 'You' : m.staff ?? 'Ajar'}</P><P>{m.body}</P></Card>)}
      </ScrollView>
      {error ? <Note kind="bad">{error}</Note> : null}
      <View style={{ gap: space.s }}>
        <Field label="Write a message" value={text} onChangeText={setText} maxLength={2000} />
        <Button title="Send" busy={busy} disabled={!text.trim()} onPress={() => act({ action: 'send', text: text.trim() }, () => setText(''))} />
        <Button kind="quiet" title="Talk to a person" onPress={() => act({ action: 'person' })} />
        {token && !hasContact ? <>
          <Field label="Email or mobile number, so we can reach you" value={contact} onChangeText={setContact} autoCapitalize="none" />
          <Button kind="quiet" title="Save contact" disabled={!contact.trim()} onPress={() => act({ action: 'contact', [contact.includes('@') ? 'email' : 'phone']: contact.trim() }, () => { setContact(''); setHasContact(true); })} />
        </> : null}
      </View>
    </Screen>
  );
}
