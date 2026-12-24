import Link from 'next/link';
import { toBlocks } from '@almash/kit/src/esign/content.ts';

// Admin-written text (pages, posts, FAQ answers) in simple blocks: "## " a heading, "- " a list item, a blank line
// between paragraphs, and [words](/a-page) a link to a page of this site. Rendered as text only, never as HTML, and only an
// address that starts with one slash becomes a link, so nothing an editor types can run on the page or lead off the site.
const LINK = /\[([^\]\n]{1,120})\]\((\/(?![/\\])[A-Za-z0-9/_-]{0,200})\)/g;
export function inline(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) { if (m.index > at) out.push(text.slice(at, m.index)); out.push(<Link key={m.index} href={m[2]!}>{m[1]}</Link>); at = m.index + m[0].length; }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
export function Blocks({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let items: string[] = [];
  const flush = (k: number) => { if (items.length) { out.push(<ul key={`u${k}`}>{items.map((x, i) => <li key={i}>{inline(x)}</li>)}</ul>); items = []; } };
  toBlocks(text).forEach((b, i) => {
    if (b.t === 'li') { items.push(b.text); return; }
    flush(i);
    out.push(b.t === 'p' ? <p key={i}>{inline(b.text)}</p> : <h2 key={i}>{b.text}</h2>);
  });
  flush(-1);
  return <>{out}</>;
}
