import type { CustomBlocks } from '@almash/kit/native-app/Blocks';
import type { Block, Item } from '@almash/kit/native-app/view';
import type { Card } from '../adapt';
import { photoBlocks } from '../screens/Photo';
import { Form } from './Form';
import { Actions, SearchBox, type Action } from './Home';
import { Cards, Chips, Gallery, Records, Rows, Stats, Tiles, type Stat } from './Lists';

// Every part of a page the app draws itself. src/adapt.ts turns the server's plain blocks into the first group; the
// server names the second group directly (src/server/mobile-views in the site).
export const blocks: CustomBlocks = {
  ...photoBlocks,
  form: (p, x) => { const b = p.form as Extract<Block, { t: 'form' }>; return <Form key={`${b.id}:${b.submit.act}`} b={b} run={x.run} busy={x.busy} go={x.go} />; },
  rows: (p, { go }) => <Rows {...(p as { title?: string; items: Item[]; empty?: string })} go={go} />,
  gallery: (p, { go }) => <Gallery {...(p as { photos: Array<{ src: string; alt: string }>; ratio: number })} go={go} />,
  chips: (p, { go }) => <Chips {...(p as { items: Array<{ label: string; to: string; on?: boolean }> })} go={go} />,
  stats: (p) => <Stats {...(p as { items: Stat[] })} />,
  records: (p) => <Records {...(p as { head: string[]; rows: string[][]; right: number[] })} />,
  cards: (p, { go }) => <Cards key={String(p.next ?? '')} {...(p as { cards: Card[]; title?: string; rail?: boolean; more?: { label: string; to: string }; next?: string })} go={go} />,
  search: (p, { go }) => <SearchBox key={String(p.q ?? '')} {...(p as { place?: { id: string; name: string }; q?: string; to?: string; area?: string })} go={go} />,
  actions: (p, x) => <Actions items={p.items as Action[]} go={x.go} run={x.run} />,
  tiles: (p, { go }) => <Tiles {...(p as { title: string; items: Array<{ id: string; label: string; to: string }> })} go={go} />
};
