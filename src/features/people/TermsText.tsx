import type { Block } from '@almash/kit/src/esign/content.ts';

/** The text of terms as it is signed. */
export const TermsText = ({ blocks }: { blocks: Block[] }) => <div className="card stack terms-doc" data-testid="terms">{blocks.map((b, i) => b.t === 'title' ? <h2 key={i}>{b.text}</h2> : b.t === 'h' ? <h3 key={i}>{b.text}</h3> : b.t === 'li' ? <p key={i}>&bull; {b.text}</p> : <p key={i} style={{ whiteSpace: 'pre-line' }}>{b.text}</p>)}</div>;
