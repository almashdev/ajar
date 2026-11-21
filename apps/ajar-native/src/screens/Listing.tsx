import { useEffect, useState } from 'react';
import { Linking, ScrollView, Share } from 'react-native';
import { money } from '../api';
import { api } from '../session';
import { Button, Card, H1, Note, P, Screen, Skeleton } from '../ui';

type L = { title: string; slug?: string; description?: string; price_day_cents?: number; place?: string; deposit_cents?: number };
export function Listing({ slug }: { slug: string }) {
  const [l, setL] = useState<L | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.listing(slug).then((r) => (r.ok ? setL(r.data as L) : setErr(r.error))); }, [slug]);
  const url = `https://ajar.rent/listing/${encodeURIComponent(slug)}`;
  if (err) return <Screen><Note kind="bad">{err}</Note></Screen>;
  if (!l) return <Screen><Skeleton rows={1} height={220} /><Skeleton rows={2} height={48} /></Screen>;
  return (
    <ScrollView>
      <Screen>
        <H1>{l.title}</H1>
        {l.place ? <P quiet>{l.place}</P> : null}
        <Card>
          {typeof l.price_day_cents === 'number' ? <P>{money(l.price_day_cents)} a day</P> : null}
          {typeof l.deposit_cents === 'number' && l.deposit_cents > 0 ? <P quiet>Refundable deposit {money(l.deposit_cents)}, held on your card.</P> : null}
        </Card>
        {l.description ? <P>{l.description}</P> : null}
        <Button title="Ask to rent" onPress={() => Linking.openURL(`${url}#request`)} />
        <Button kind="quiet" title="Share" onPress={() => Share.share({ message: `${l.title} on Ajar: ${url}`, url })} />
      </Screen>
    </ScrollView>
  );
}
