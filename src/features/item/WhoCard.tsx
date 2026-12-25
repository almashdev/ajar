import Link from 'next/link';
import { answerWords } from '@/features/listing/answers';
import { media } from '@/server/site';
import { checksOf, whoLine, type Who } from './facts';

/** Who somebody rents from: their picture or letter, the checks they passed, how fast they answer and what renters said. Only facts we hold. */
export interface WhoFacts extends Who { logo?: string | null; bio?: string | null; response_minutes?: number | null; accept_percent?: number | null; rating?: { count: number; average: number | null } }
export function WhoCard({ w, shop, heading, children }: { w: WhoFacts; /** the member's own page */ shop?: string | null; /** on the member's own page the name is the page heading */ heading?: 'h1'; children?: React.ReactNode }) {
  const name = w.business ?? w.first, checks = checksOf(w), answers = answerWords(w), H = heading ?? 'p', stars = w.rating?.count && w.rating.average ? `${Number(w.rating.average).toFixed(1)} of 5 from ${w.rating.count} ${w.rating.count === 1 ? 'review' : 'reviews'}` : null;
  return (
    <div className="who" data-testid="who">
      <span className="who-pic">{w.logo ? <img src={media(w.logo)} alt="" width={72} height={72} loading="lazy" /> : <span aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>}</span>
      <div className="who-in">
        <H className="who-name">{shop ? <Link href={`/shop/${shop}`}>{name}</Link> : name}</H>
        <p className="muted small">{whoLine(w)}</p>
        {stars ? <p className="small"><strong>{stars}</strong></p> : null}
        {checks.length ? <ul className="who-ok" aria-label="Checks passed">{checks.map((c) => <li key={c}><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 10.5l4 4 8-9" /></svg>{c}</li>)}</ul> : null}
        {answers.length ? <p className="small" data-testid="answers">{answers.join('. ')}.</p> : null}
      </div>
      {w.bio || children ? <div className="who-more">{w.bio ? <p>{w.bio}</p> : null}{children}</div> : null}
    </div>
  );
}
