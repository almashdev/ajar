import Link from 'next/link';
import { Form } from '@/features/forms/Form';
import { shortDate } from '@/lib/dates';
import { askListing } from '@/server/actions/questions';

/** Questions to the lister. Answered ones stand here for everyone; the reader's own waiting ones say so. */
export interface Question { id: string; body: string; answer: string | null; status: 'open' | 'answered'; at: string; answered_at: string | null; mine: boolean | null }
export function Questions({ slug, list, name, signedIn, mine }: { slug: string; list: Question[]; name: string; signedIn: boolean; /** the reader is the lister */ mine: boolean }) {
  return (
    <section id="questions" className="lp-sec" aria-labelledby="q-h" data-testid="questions">
      <h2 id="q-h">Questions to {name}</h2>
      {list.length ? <ul className="qa">{list.map((q) => <li key={q.id}><p className="qa-q">{q.body}</p>{q.answer ? <p>{q.answer}</p> : <p className="muted">{q.mine ? 'You asked this. We email you the answer.' : 'No answer yet.'}</p>}<small className="muted">{q.answered_at ? `Answered ${shortDate(q.answered_at)}` : `Asked ${shortDate(q.at)}`}</small></li>)}</ul>
        : <p className="muted">{mine ? 'No questions yet. You get an email when somebody asks, and answer on your listing page.' : `No questions yet. ${name} answers here, for everyone to read.`}</p>}
      {mine ? null : signedIn ? <Form action={askListing} submit="Ask" variant="ghost" busyText="Sending" testId="question-form" keep={`question-${slug}`} className="form qa-form"><input type="hidden" name="slug" value={slug} />
        <label className="field"><span>Your question</span><textarea name="body" required minLength={5} maxLength={500} rows={2} placeholder="Does it come with a charger?" /><small>Everyone can read it, without your name. Phone numbers and emails are hidden.</small></label></Form>
        : <p><Link className="btn btn--ghost ghost" rel="nofollow" href={`/sign-in?next=${encodeURIComponent(`/listing/${slug}#questions`)}`}>Sign in to ask a question</Link></p>}
    </section>
  );
}
