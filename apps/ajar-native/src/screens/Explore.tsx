import { useCallback, useEffect, useState } from 'react';
import { FlatList, Image, Pressable, RefreshControl, Text, View } from 'react-native';
import { money, type Row } from '../api';
import { api } from '../session';
import { Card, Empty, Enter, Field, Note, Screen, Skeleton, useTheme } from '../ui';
import { HIT, space } from '../theme';

export function Explore({ open }: { open: (slug: string) => void }) {
  const { c } = useTheme();
  const [q, setQ] = useState(''); const [rows, setRows] = useState<Row[] | null>(null); const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async (words: string) => {
    const r = await api.search({ q: words, sort: 'newest' });
    if (r.ok) { setRows(r.data.rows); setErr(null); } else setErr(r.error);
  }, []);
  useEffect(() => { const t = setTimeout(() => load(q), 250); return () => clearTimeout(t); }, [q, load]);
  return (
    <Screen>
      <Field label="What do you need?" value={q} onChangeText={setQ} placeholder="A tent, a drill, a camera" enterKeyHint="search" returnKeyType="search" />
      {err ? <Note kind="bad">{err}</Note> : null}
      {rows === null ? <Skeleton rows={4} height={96} /> : (
        <FlatList data={rows} keyExtractor={(r) => r.id} contentContainerStyle={{ gap: space.m, paddingBottom: space.xl }}
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => load(q)} />}
          ListEmptyComponent={<Empty title="Nothing here yet" body="Try fewer words or another item. New listings arrive every day." />}
          renderItem={({ item, index }) => (
            <Enter index={index}>
              <Pressable accessibilityRole="link" onPress={() => open(item.slug)} style={{ minHeight: HIT }}>
                <Card>
                  <View style={{ flexDirection: 'row', gap: space.m }}>
                    {item.photo ? <Image source={{ uri: `https://ajar.rent/media/${item.photo.key}` }} alt={item.photo.alt} style={{ width: 72, height: 72, borderRadius: 10, backgroundColor: c.surface }} /> : null}
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text numberOfLines={2} style={{ fontSize: 16, fontWeight: '600', color: c.text }}>{item.title}</Text>
                      <Text numberOfLines={1} style={{ color: c.text2 }}>{item.place}</Text>
                      <Text style={{ color: c.ink, fontWeight: '700' }}>{money(item.price_day_cents)} a day</Text>
                    </View>
                  </View>
                </Card>
              </Pressable>
            </Enter>
          )} />
      )}
    </Screen>
  );
}
