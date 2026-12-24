import { TRACK, trackAt, type Next } from './next';

// The top of a rental page: where it is on its way, and the one thing to do now (or who we are waiting for).
export function RentalNext({ status, next }: { status: string; next: Next | null }) {
  const at = trackAt(status);
  return (
    <>
      {at !== null ? <ol className="track" aria-label="Where this rental is">{TRACK.map((t, i) => <li key={t} data-s={i < at ? 'done' : i === at ? 'now' : 'todo'} aria-current={i === at ? 'step' : undefined}>{t}</li>)}</ol> : null}
      {next ? <div className={`rnext${next.mine ? ' mine' : ''}`} data-testid="next-step"><p className="rnext-t">{next.title}</p><p>{next.body}</p>{next.to ? <a className="btn btn--primary amber" href={next.to}>{next.label}</a> : null}</div> : null}
    </>
  );
}
