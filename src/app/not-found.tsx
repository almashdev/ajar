import Link from 'next/link';

export const metadata = { title: 'Page not found | Ajar', robots: { index: false, follow: true } };
export default function NotFound() {
  return (
    <main id="main" className="wrap narrow center" style={{ padding: '64px 20px' }}>
      <h1>This door is closed</h1>
      <p className="muted">The page you asked for is not here. It may have been rented out, renamed or removed.</p>
      <p className="row" style={{ justifyContent: 'center' }}><Link className="btn btn--primary" href="/rent">Browse rentals</Link><Link className="btn btn--ghost ghost" href="/">Go to the home page</Link></p>
    </main>
  );
}
