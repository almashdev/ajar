import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, Text, TextInput, View, type ScrollViewInstance, type HostInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import Constants from 'expo-constants';
import { ChatCards, ChatChoices, useChatScroll } from '@almash/kit/native-app/ChatCards';
import { useChatUi, type ChatUi } from '@almash/kit/chat/use-chat-ui';
import { go, SITE } from '../nav';
import { Button, Card, Field, Note, P, useTheme } from '../ui';
import { HIT, radius, space, type } from '../theme';

// The website's live chat as a screen: the same /api/chat requests; the conversation's secret is kept on this phone.
type Msg = { id: number; sender: 'visitor' | 'ai' | 'staff' | 'system'; body: string; staff?: string | null; ui?: ChatUi | null };
type Answer = { ok: boolean; error?: string; status?: string; token?: string; has_contact?: boolean; messages?: Msg[]; choices?: string[]; greeting?: string | null; liked?: string[]; passed?: string[] };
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
  const [status, setStatus] = useState('ai');
  const [error, setError] = useState('');
  const { c } = useTheme();
  const box = useRef<HostInstance>(null), [top, setTop] = useState(0);
  const last = useRef(0);
  const list = useRef<ScrollViewInstance>(null);

  const merge = useCallback((a: Answer) => {
    if (!a.ok) { if (a.error === 'not_found') { void SecureStore.deleteItemAsync(KEY); setToken(null); setMsgs([]); last.current = 0; } return; }
    if (a.status) setStatus(a.status);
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

  const { hello, tastes, taste, choices } = useChatUi({ post, token, msgs, status, open: true, page: () => '/app', onError: setError });
  const { place, follow } = useChatScroll(list, msgs, '', true);

  const ensure = async (): Promise<string | null> => {
    if (token) return token;
    const a = await post({ action: 'open', vid: await vid(), page: '/app', greet: true });
    if (!a.ok || !a.token) return null;
    await SecureStore.setItemAsync(KEY, a.token);
    setToken(a.token); merge(a);
    return a.token;
  };
  const act = async (body: Record<string, unknown>, done?: () => void) => {
    if (busy) return;
    setBusy(true); setError('');
    const t = await ensure();
    const a = t ? await post({ ...body, token: t, after: last.current }) : null;
    setBusy(false);
    if (!a?.ok) return setError(a?.error === 'rate' ? 'That is a lot of messages. Wait a few minutes.' : 'Chat is not available right now. Please try again.');
    merge(a); done?.();
  };

  const say = (words: string) => act({ action: 'send', text: words });

  return (
    <SafeAreaView edges={{ top: 'off', left: 'additive', right: 'additive', bottom: 'additive' }} style={{ flex: 1, backgroundColor: c.bg }}>
      <View ref={box} onLayout={() => box.current?.measureInWindow((_x, y) => setTop(y || 0))} style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top} style={{ flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
          <ScrollView ref={list} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, gap: space.m }} onContentSizeChange={follow}>
            {msgs.length === 0 ? <P quiet>{hello?.greeting || 'Ask how renting works or about an item, or ask for a person.'}</P> : null}
            {msgs.map((m) => {
              const mine = m.sender === 'visitor';
              return (
                <View key={m.id} onLayout={place(m.id)} style={{ gap: space.s }}>
                <View accessible style={{ maxWidth: '84%', alignSelf: mine ? 'flex-end' : 'flex-start', gap: 2 }}>
                  {mine ? null : <Text style={{ color: c.text2, fontSize: type.small }}>{m.staff ?? 'Ajar'}</Text>}
                  <View style={{ paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.outer, backgroundColor: mine ? c.ink : c.card, borderWidth: mine ? 0 : 1, borderColor: c.line }}><Text style={{ color: mine ? c.onInk : c.text, fontSize: type.body, lineHeight: 22 }}>{m.body}</Text></View>
                </View>
                {m.ui?.cards?.length ? <ChatCards cards={m.ui.cards} tastes={tastes} onTaste={taste} onSay={say} onOpen={go} site={SITE} busy={busy} /> : null}
                </View>);
            })}
            <ChatChoices choices={choices} onSay={say} busy={busy} />
            {token && !hasContact ? <Card>
              <Field label="Email or mobile number, so we can reach you" value={contact} onChangeText={setContact} autoCapitalize="none" autoCorrect={false} />
              <Button kind="quiet" title="Save contact" disabled={!contact.trim()} onPress={() => act({ action: 'contact', [contact.includes('@') ? 'email' : 'phone']: contact.trim() }, () => { setContact(''); setHasContact(true); })} />
            </Card> : null}
          </ScrollView>
          <View style={{ padding: space.m, gap: space.s, borderTopWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
            {error ? <Note kind="bad">{error}</Note> : null}
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.s }}>
              <TextInput value={text} onChangeText={setText} maxLength={2000} multiline placeholder="Write a message" placeholderTextColor={c.text2} accessibilityLabel="Write a message" style={{ flex: 1, minWidth: 0, minHeight: HIT, maxHeight: 120, fontSize: type.input, paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: HIT / 2, borderWidth: 1, borderColor: c.line, backgroundColor: c.bg, color: c.text }} />
              <Button title="Send" busy={busy} disabled={!text.trim()} onPress={() => act({ action: 'send', text: text.trim() }, () => setText(''))} />
            </View>
            <Button kind="quiet" title="Talk to a person" onPress={() => act({ action: 'person' })} />
          </View>
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}
