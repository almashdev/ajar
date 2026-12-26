import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import Constants from 'expo-constants';
import { ChatTalk } from '@almash/kit/native-app/ChatTalk';
import { useVisitorChat } from '@almash/kit/chat/use-visitor-chat';
import type { Poll } from '@almash/kit/chat/visitor-state';
import { go, SITE } from '../nav';
import { useTheme } from '../ui';

// The website's live chat as a screen, drawn by the kit: the same /api/chat requests; the conversation's secret is kept on this phone.
const KEY = 'ajar.chat', VID = 'ajar.chat.vid';
const extra = (Constants.expoConfig?.extra ?? {}) as { apiBase?: string };
const URL_CHAT = (extra.apiBase ?? 'https://ajar.rent/api/m/v1').replace(/\/m\/v1$/, '/chat');
const post = async (body: Record<string, unknown>) => (await (await fetch(URL_CHAT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()) as Poll;
const keep = { get: () => SecureStore.getItemAsync(KEY), set: (t: string | null) => (t ? SecureStore.setItemAsync(KEY, t) : SecureStore.deleteItemAsync(KEY)) };
const vid = async () => {
  let v = await SecureStore.getItemAsync(VID);
  if (!v) { v = randomUUID(); await SecureStore.setItemAsync(VID, v); }
  return v;
};

export function Chat(_: { path?: string }) {
  const { c } = useTheme(), [active, setActive] = useState(true);
  useEffect(() => { const s = AppState.addEventListener('change', (to) => setActive(to === 'active')); return () => s.remove(); }, []);
  const chat = useVisitorChat({ post, keep, vid, page: () => '/app', open: true, active });
  return (
    <SafeAreaView edges={{ top: 'off', left: 'additive', right: 'additive', bottom: 'off' }} style={{ flex: 1, backgroundColor: c.bg }}>
      <ChatTalk chat={chat} site={SITE} onOpen={go} maxWidth={720} />
    </SafeAreaView>
  );
}
