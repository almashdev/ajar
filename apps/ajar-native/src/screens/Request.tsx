import { useEffect, useState } from 'react';
import { Linking, ScrollView } from 'react-native';
import { api } from '../session';
import { Button, Card, H1, Note, P, Screen, Skeleton } from '../ui';

// One rental request. Contact details arrive masked until the rental is booked (the server decides).
export function Request({ id }: { id: string }) {
  const [v, setV] = useState<Record<string, unknown> | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.request(id).then((r) => (r.ok ? setV(r.data) : setErr(r.error))); }, [id]);
  if (err) return <Screen><Note kind="bad">{err}</Note></Screen>;
  if (!v) return <Screen><Skeleton rows={3} /></Screen>;
  const t = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : null);
  return (
    <ScrollView>
      <Screen>
        <H1>{t('title') ?? 'Rental'}</H1>
        <Card>{t('status') ? <P>{t('status')}</P> : null}{t('starts_on') ? <P quiet>{`${t('starts_on')} to ${t('ends_on') ?? ''}`}</P> : null}</Card>
        <Button title="Open messages and details" onPress={() => Linking.openURL(`https://ajar.rent/account/requests/${encodeURIComponent(id)}`)} />
      </Screen>
    </ScrollView>
  );
}
