'use server';
import { api } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import type { Card } from '@/server/site';

// The home page rails for this visitor (YP-41): the ids their browser remembers, their area, and (signed in) their
// saved listings and own area. Read only; nothing is written about the visitor.
export async function homeForYou(recent: string[], place: string): Promise<Array<{ id: string; title: string; rows: Card[]; more?: string }>> {
  const ids = (Array.isArray(recent) ? recent : []).filter((x) => typeof x === 'string' && /^[0-9a-f-]{36}$/.test(x)).slice(0, 20);
  const a = await currentAccount().catch(() => null);
  const r = await api<{ rails: Array<{ id: string; title: string; rows: Card[]; more?: string }> }>('home_for_you', { account_id: a?.id ?? null, recent: ids, place: /^[a-z0-9_-]{1,40}$/.test(place) ? place : '' }).catch(() => ({ rails: [] }));
  return r.rails;
}
