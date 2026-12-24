import Link from 'next/link';

/** The words of a missing page, with a closed door: used with the site header (inside the site) and without it. */
export function Closed() {
  return (
    <div className="wrap narrow center closed">
      <svg viewBox="0 0 120 150" width="120" height="150" aria-hidden="true"><path d="M8 148V60a52 52 0 0 1 104 0v88z" fill="#E8A33D" /><path d="M16 148V60a44 44 0 0 1 88 0v88z" fill="#1E6F5C" />
        <path d="M60 18v130M28 76h22v26H28zM70 76h22v26H70zM28 112h22v24H28zM70 112h22v24H70z" fill="none" stroke="#12322B" strokeWidth="3" /><circle cx="54" cy="107" r="3.5" fill="#FBF6EC" /><circle cx="66" cy="107" r="3.5" fill="#FBF6EC" /></svg>
      <h1>This door is closed</h1>
      <p className="muted">The page you asked for is not here. It may have been rented out, renamed or removed.</p>
      <form className="searchbar" action="/search" role="search"><input type="search" name="q" aria-label="What do you need?" placeholder="What do you need?" /><button className="btn btn--primary amber" type="submit">Search rentals</button></form>
      <p className="row" style={{ justifyContent: 'center' }}><Link className="btn btn--ghost ghost" href="/rent">Browse rentals</Link><Link className="btn btn--ghost ghost" href="/">Go to the home page</Link></p>
    </div>
  );
}
