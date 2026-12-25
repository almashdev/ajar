import Link from 'next/link';
import type { Category } from '@/server/site';
import { Doorway } from './CatIcon';

// Every category as a doorway with its own drawing. The examples stay in the page on a phone for search, shown from 640 px up.
export function CategoryTiles({ categories }: { categories: Category[] }) {
  return <ul className="tiles cat-tiles">{categories.map((c) => <li key={c.id}><Link className="tile" href={`/rent/${c.id}`}><Doorway id={c.id} /><span className="tile-text"><b>{c.name}</b><span className="tile-eg">{c.examples}</span></span></Link></li>)}</ul>;
}
