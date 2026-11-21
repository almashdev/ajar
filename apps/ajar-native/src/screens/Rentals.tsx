import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, Text } from 'react-native';
import type { Me } from '../api';
import { api } from '../session';
import { Button, Card, Empty, Enter, H1, Note, P, Screen, Skeleton, success, useTheme } from '../ui';
import { HIT } from '../theme';

type Req = { id: string; title?: string; status?: string; dates?: string };
export function Rentals({ openRequest }: { openRequest: (id: string) => void }) {
  const { c } = useTheme();
  const [me, setMe] = useState<Me | null>(null);
  const [home, setHome] = useState<{ received: Req[]; sent: Req[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [m, h] = await Promise.all([api.me(), api.home()]);
    if (m.ok) setMe(m.data); else setErr(m.error);
    if (h.ok) setHome({ received: h.data.received as Req[], sent: h.data.sent as Req[] });
  }, []);
  useEffect(() => { Promise.resolve().then(load); }, [load]);
  const list = (title: string, rows: Req[]) => (
    <>
      <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '600', color: c.text }}>{title}</Text>
      {rows.length === 0 ? <P quiet>None right now.</P> : rows.map((r, i) => (
        <Enter key={r.id} index={i}>
          <Pressable accessibilityRole="link" style={{ minHeight: HIT }} onPress={() => openRequest(r.id)}>
            <Card><Text numberOfLines={2} style={{ fontSize: 16, fontWeight: '600', color: c.text }}>{r.title ?? 'Rental'}</Text>{r.status ? <P quiet>{r.status}</P> : null}</Card>
          </Pressable>
        </Enter>
      ))}
    </>
  );
  return (
    <ScrollView refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}>
      <Screen>
        <H1>{me ? `Hi, ${me.first}` : 'Your rentals'}</H1>
        {err ? <Note kind="bad">{err}</Note> : null}
        {me?.terms_notice ? (
          <Card>
            <P>{me.terms_notice.title}</P><P quiet>{me.terms_notice.summary}</P>
            <Button kind="quiet" title="Read the changes" onPress={() => Linking.openURL(me.terms_notice!.url)} />
            <Button title="Got it" onPress={async () => { const r = await api.termsAck(me.terms_notice!.id); if (r.ok) { success(); load(); } }} />
          </Card>
        ) : null}
        {me?.data_checks.map((d) => (
          <Card key={d.code}>
            <Note kind={d.level === 'block' ? 'bad' : 'warn'}>{d.title}</Note><P quiet>{d.body}</P>
            <Button kind="quiet" title={d.fix_label} onPress={() => Linking.openURL(`https://ajar.rent${d.fix_url}`)} />
          </Card>
        ))}
        {home === null ? <Skeleton rows={3} /> : (home.received.length + home.sent.length === 0
          ? <Empty title="No rentals yet" body="When you ask to rent something, or someone asks to rent yours, it shows here." />
          : <>{list('Requests for your items', home.received)}{list('Your requests', home.sent)}</>)}
      </Screen>
    </ScrollView>
  );
}
