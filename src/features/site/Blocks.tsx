import { toBlocks } from '@almash/kit/src/esign/content.ts';

// Admin-written text (pages, posts, FAQ answers) in simple blocks: "## " a heading, "- " a list item, a blank line
// between paragraphs. Rendered as text only, never as HTML, so nothing an editor types can run on the page.
export function Blocks({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let items: string[] = [];
  const flush = (k: number) => { if (items.length) { out.push(<ul key={`u${k}`}>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>); items = []; } };
  toBlocks(text).forEach((b, i) => {
    if (b.t === 'li') { items.push(b.text); return; }
    flush(i);
    out.push(b.t === 'p' ? <p key={i}>{b.text}</p> : <h2 key={i}>{b.text}</h2>);
  });
  flush(-1);
  return <>{out}</>;
}
