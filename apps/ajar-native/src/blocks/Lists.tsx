import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View, useWindowDimensions, type HostInstance, type ScrollViewInstance } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useLayout } from '@almash/kit/native-app/Layout';
import type { Item, ViewDoc } from '@almash/kit/native-app/view';
import { Badge, Button, H2, Photo, Pressy, useTheme } from '../ui';
import { HIT, radius, space, type } from '../theme';
import { Icon, hasIcon } from '../icons';
import { across as columns, once, pageOf, type Card } from '../adapt';
import { views } from '../session';
import { photoLocked } from '@almash/kit/leads';
import { PhoneBox } from '@almash/kit/native-app/PhoneBox';
import { PagePath, boxCount, boxPhone, useBox } from '../leads';

type Go = (to: string) => void;
export const Quiet = ({ children }: { children: string }) => { const { c } = useTheme(); return <Text style={{ color: c.text2, fontSize: type.body, lineHeight: 22, paddingVertical: space.s }}>{children}</Text>; };

/** Rows of a list, in one card: a picture, the words, a coloured state and an arrow when it opens something. */
export function Rows({ title, items, empty, go }: { title?: string; items: Item[]; empty?: string; go: Go }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space.s }}>
      {title ? <H2>{title}</H2> : null}
      {!items.length ? <Quiet>{empty ?? 'Nothing here yet.'}</Quiet> : (
        <View style={{ borderRadius: radius.outer, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, overflow: 'hidden' }}>
          {items.map((x, i) => {
            const row = (
              <View style={{ minHeight: HIT + 8, flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l, paddingVertical: space.m, borderTopWidth: i ? 1 : 0, borderColor: c.line }}>
                {x.image ? <View style={{ width: 56 }}><Photo uri={x.image} alt="" ratio={1} /></View> : null}
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: c.text, fontSize: type.body, fontWeight: '600' }}>{x.title}</Text>
                  {x.detail ? <Text style={{ color: c.text2, fontSize: type.small, lineHeight: 18 }}>{x.detail}</Text> : null}
                  {x.badge ? <Badge kind={x.badge.tone ?? 'accent'}>{x.badge.text}</Badge> : null}
                </View>
                {x.trailing ? <Text style={{ color: c.text2, fontSize: type.small, flexShrink: 0, maxWidth: '40%', textAlign: 'right' }}>{x.trailing}</Text> : null}
                {x.to ? <Icon name="next" color={c.text2} size={18} /> : null}
              </View>);
            return x.to ? <Pressy key={x.id} role="link" label={[x.title, x.detail, x.badge?.text, x.trailing].filter(Boolean).join('. ')} onPress={() => go(x.to!)}>{row}</Pressy> : <View key={x.id}>{row}</View>;
          })}
        </View>)}
    </View>
  );
}
function CardFace({ x, go, width }: { x: Card; go: Go; width: number | `${number}%` }) {
  const { c } = useTheme(), shape = x.price ? 1 : 1.15;
  return (
    <Pressy role="link" label={[x.price && [x.price, x.unit].filter(Boolean).join(' '), x.title, ...x.lines, x.tag].filter(Boolean).join('. ')} onPress={() => go(x.to)} style={{ width }}>
      <View style={{ gap: 2 }}>
        <View>{x.image ? <Photo uri={x.image} alt={x.alt ?? x.title} ratio={shape} /> : <View style={{ aspectRatio: shape, borderRadius: radius.inner, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}><Icon name="bag" color={c.text2} size={32} /></View>}
          {x.tag ? <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ position: 'absolute', maxWidth: '94%', left: space.xs, bottom: space.xs, overflow: 'hidden', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, fontSize: type.small, backgroundColor: c.card, color: c.text2 }}>{x.tag}</Text> : null}</View>
        {x.price ? <Text style={{ color: c.text, fontSize: type.body, fontWeight: '700', marginTop: space.xs }}>{x.price}{x.unit ? <Text style={{ fontSize: type.small, fontWeight: '400', color: c.text2 }}> {x.unit}</Text> : null}</Text> : null}
        <Text numberOfLines={x.price ? 2 : undefined} style={x.price ? { color: c.text, fontSize: type.small, lineHeight: 18 } : { color: c.text, fontSize: type.body, fontWeight: '600', marginTop: space.xs }}>{x.title}</Text>
        {x.lines.map((l, i) => <Text key={i} numberOfLines={x.price ? 1 : undefined} style={{ color: i || x.price ? c.text2 : c.text, fontSize: type.small }}>{l}</Text>)}
      </View>
    </Pressy>
  );
}
/** Pages of a feed that load by themselves while the person scrolls; after that, a button, so what stands below can be reached. */
const BY_ITSELF = 4, LOOK_MS = 400;
function useFeed(first: Card[], start?: string) {
  const [got, setGot] = useState<{ cards: Card[]; next?: string; pages: number }>({ cards: [], next: start, pages: 0 }), [state, setState] = useState<'' | 'busy' | 'failed'>('');
  const busy = useRef(false), end = useRef<HostInstance>(null), { height } = useWindowDimensions(), focused = useIsFocused();
  const load = useCallback(async () => {
    if (busy.current || !got.next) return;
    busy.current = true; setState('busy');
    const r = await views.get<ViewDoc>(`/v${got.next}`), p = r.ok ? pageOf(r.data) : null;
    if (p) setGot((x) => ({ cards: [...x.cards, ...p.cards], next: p.next, pages: x.pages + 1 }));
    setState(p ? '' : 'failed'); busy.current = false;
  }, [got.next]);
  const auto = !!got.next && got.pages < BY_ITSELF && state === '' && focused;
  // the screen's list belongs to the kit and tells no scroll position, so the end of the cards is asked where it stands
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => end.current?.measureInWindow((_x, y, w) => { if (w > 0 && y < height * 2) void load(); }), LOOK_MS);
    return () => clearInterval(t);
  }, [auto, height, load]);
  return { cards: got.cards.length ? once([...first, ...got.cards]) : first, end, state, auto, more: !!got.next, load };
}
/** Listings: two across on a phone, more on a tablet; `rail` puts them in one row that slides, `next` is the page after these. */
export function Cards({ title, more, rail, cards: first, next, go }: { title?: string; more?: { label: string; to: string }; rail?: boolean; cards: Card[]; next?: string; go: Go }) {
  const { cards, end, state, auto, more: further, load } = useFeed(first, next);
  const { cls } = useLayout(), { width, fontScale } = useWindowDimensions(), across = columns(cls, width, fontScale);
  return (
    <View style={{ gap: space.m }}>
      {title ? <Head title={title} more={more} go={go} /> : null}
      {rail ? <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l }} contentContainerStyle={{ paddingHorizontal: space.l, gap: space.m }}>{cards.map((x) => <CardFace key={x.to} x={x} go={go} width={Math.min(280, Math.round(168 * Math.max(1, fontScale)))} />)}</ScrollView>
        : <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -space.s, rowGap: space.l }}>{cards.map((x, i) => <View key={`${x.to}-${i}`} style={{ width: `${100 / across}%`, paddingHorizontal: space.s }}><CardFace x={x} go={go} width="100%" /></View>)}</View>}
      {next ? <View ref={end} collapsable={false} style={{ minHeight: 1 }}>{state === 'busy' || auto ? <Quiet>Loading more</Quiet> : further ? <Button kind="quiet" title={state === 'failed' ? 'That did not load. Try again' : 'Show more'} onPress={() => void load()} /> : null}</View> : null}
    </View>
  );
}
export function Head({ title, more, go }: { title: string; more?: { label: string; to: string }; go: Go }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
      <View style={{ flex: 1 }}><H2>{title}</H2></View>
      {more ? <Pressy role="link" label={`${more.label}: ${title}`} onPress={() => go(more.to)}><Text style={{ color: c.ink, fontSize: type.body, fontWeight: '600' }}>{more.label}</Text></Pressy> : null}
    </View>
  );
}
/** Photos to swipe through, one at a time, with the count. */
export function Gallery({ photos, ratio, go }: { photos: Array<{ src: string; alt: string }>; ratio: number; go: Go }) {
  const { c } = useTheme(), path = useContext(PagePath);
  const [w, setW] = useState(0), [at, setAt] = useState(0), [asking, setAsking] = useState(false), [free, setFree] = useState(false);
  // a listing's photos after the free ones ask for a phone number once (src/leads.ts)
  const box = useBox(!!path?.startsWith('/listing/')), strip = useRef<ScrollViewInstance>(null), gated = !!box && !free;
  const seen = (i: number) => {
    // only on the way forward: closing the box slides back over the same photo
    if (gated && !asking && i > at && photoLocked(i, photos.length, box.rules)) { setAsking(true); boxCount('shown'); }
    setAt(i);
  };
  const back = () => { setAsking(false); if (box) strip.current?.scrollTo({ x: w * (Math.max(1, Math.floor(box.rules.free)) - 1), animated: true }); };
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ gap: space.s }}>
      <ScrollView horizontal keyboardShouldPersistTaps="handled" pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={32} onScroll={(e) => { if (w) seen(Math.max(0, Math.min(photos.length - 1, Math.round(e.nativeEvent.contentOffset.x / w)))); }} ref={strip}>
        {w ? photos.map((p, i) => <View key={i} style={{ width: w }}>{gated && photoLocked(i, photos.length, box.rules) ? <View style={{ aspectRatio: ratio, backgroundColor: c.surface, borderRadius: radius.outer }} /> : <Photo uri={p.src} alt={`${p.alt} (${i + 1} of ${photos.length})`} ratio={ratio} />}</View>) : null}
      </ScrollView>
      <View accessible={false} style={{ flexDirection: 'row', justifyContent: 'center', gap: 6 }}>{photos.slice(0, 12).map((_, i) => <View key={i} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: i === at ? c.ink : c.line }} />)}</View>
      {box ? <PhoneBox open={asking} kind="photos" words={box.words} onPhone={async (phone, offers) => { const no = await boxPhone(phone, offers, path); if (!no) { setFree(true); setAsking(false); } return no; }}
        {...(box.rules.skip ? { onSkip: () => { boxCount('skipped'); setFree(true); setAsking(false); } } : {})} onSignIn={() => { back(); go(`/sign-in?next=${encodeURIComponent(path!)}`); }} onClose={() => { boxCount('closed'); back(); }} /> : null}
    </View>
  );
}
/** Filters in one row that slides; the chosen one is filled. */
export function Chips({ items, go }: { items: Array<{ label: string; to: string; on?: boolean }>; go: Go }) {
  // a few stay in view, a label longer than the phone wraps inside its button; many slide sideways
  if (items.length <= 4) return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>{items.map((x) => <View key={x.to} style={{ maxWidth: '100%' }}><Button kind={x.on ? 'primary' : 'quiet'} title={x.label} onPress={() => go(x.to)} /></View>)}</View>;
  return <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l }} contentContainerStyle={{ paddingHorizontal: space.l, gap: space.s }}>{items.map((x) => <Button key={x.to} kind={x.on ? 'primary' : 'quiet'} title={x.label} onPress={() => go(x.to)} />)}</ScrollView>;
}
export type Stat = { label: string; value: string; unit?: string; tone?: 'ok' | 'warn' | 'bad' | 'accent' };
/** Figures in an even grid, two across on a phone. */
export function Stats({ items }: { items: Stat[] }) {
  const { c } = useTheme(), { cls } = useLayout();
  const across = Math.min(items.length, cls === 'compact' ? 2 : 4);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', margin: -space.xs }}>
      {items.map((x, i) => (
        <View key={i} style={{ width: `${100 / across}%`, padding: space.xs }}>
          <View style={{ flex: 1, padding: space.m, gap: 2, borderRadius: radius.outer, borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
            <Text style={{ fontSize: type.h2, fontWeight: '700', color: x.tone && x.tone !== 'accent' ? c[x.tone] : c.text }}>{x.value}{x.unit ? <Text style={{ fontSize: type.small, fontWeight: '500', color: c.text2 }}> {x.unit}</Text> : null}</Text>
            <Text style={{ fontSize: type.small, color: c.text2 }}>{x.label}</Text>
          </View>
        </View>))}
    </View>
  );
}
/** A wide table: a card a row on a phone, the table on a tablet. */
export function Records({ head, rows, right }: { head: string[]; rows: string[][]; right: number[] }) {
  const { c } = useTheme(), { cls } = useLayout();
  const line = { borderColor: c.line };
  if (cls !== 'compact') return (
    <View style={{ borderWidth: 1, ...line, borderRadius: radius.inner, overflow: 'hidden' }}>
      {[head, ...rows].map((r, y) => <View key={y} style={{ flexDirection: 'row', backgroundColor: y ? c.card : c.surface, borderTopWidth: y ? 1 : 0, ...line }}>{r.map((x, i) => <Text key={i} style={{ flex: 1, padding: space.m, fontSize: type.small, color: y ? c.text : c.text2, fontWeight: y ? '400' : '700', textAlign: right.includes(i) ? 'right' : 'left' }}>{x}</Text>)}</View>)}
    </View>);
  if (!rows.length) return <Quiet>Nothing here yet.</Quiet>;
  // a row that starts with a code (an account number; a total has none) is known by the code and the name after it
  const code = !!rows[0]![0] && rows.every((r) => /^\d{0,8}$/.test(r[0] ?? '') && r.length > 2), at = code ? 2 : 1;
  return (
    <View style={{ borderRadius: radius.outer, borderWidth: 1, ...line, backgroundColor: c.card }}>
      {rows.map((r, y) => (
        <View key={y} style={{ padding: space.l, gap: space.xs, borderTopWidth: y ? 1 : 0, ...line }}>
          <Text style={{ color: c.text, fontSize: type.body, fontWeight: '600' }}>{r.slice(0, at).join(' ').trim()}</Text>
          {r.slice(at).map((x, i) => (x ? <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.m }}><Text style={{ color: c.text2, fontSize: type.small, flexShrink: 1 }}>{head[i + at]}</Text><Text style={{ color: c.text, fontSize: type.small, flexShrink: 2, textAlign: 'right' }}>{x}</Text></View> : null))}
        </View>))}
    </View>
  );
}
/** The categories with their pictures: the way in for a renter. */
export function Tiles({ title, items, go }: { title: string; items: Array<{ id: string; label: string; to: string }>; go: Go }) {
  const { c } = useTheme(), { cls } = useLayout(), [all, setAll] = useState(false);
  const across = cls === 'expanded' ? 9 : cls === 'medium' ? 6 : 4, first = across * 2;
  const shown = all || items.length <= first ? items : items.slice(0, first);
  return (
    <View style={{ gap: space.m }}>
      <H2>{title}</H2>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space.m, marginHorizontal: -space.xs }}>
        {shown.map((x) => (
          <Pressy key={x.id} role="link" label={x.label} onPress={() => go(x.to)} style={{ width: `${100 / across}%` }}>
            <View style={{ alignItems: 'center', gap: space.xs, paddingHorizontal: 2 }}>
              <View style={{ width: 60, height: 60, borderRadius: radius.outer, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}><Icon name={hasIcon(x.id) ? x.id : 'bag'} color={c.ink} size={28} /></View>
              <Text maxFontSizeMultiplier={1.3} style={{ color: c.text, fontSize: type.small, lineHeight: 16, textAlign: 'center' }}>{x.label}</Text>
            </View>
          </Pressy>))}
      </View>
      {items.length > first ? <Button kind="quiet" title={all ? 'Show fewer' : `All ${items.length} categories`} onPress={() => setAll(!all)} /> : null}
    </View>
  );
}
