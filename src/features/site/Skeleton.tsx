// Loading skeletons shaped like what is coming (owner design rule: never a bare spinner). One per kind of page; each
// route group's loading.tsx picks the one that matches its pages. Screen readers hear one "Loading" status.
const Sr = () => <span className="sr-only" role="status">Loading</span>;
export function SkeletonCards({ n = 8 }: { n?: number }) {
  return <div className="wrap" style={{ paddingTop: 24 }} aria-busy="true"><Sr /><span className="sk title" /><div className="sk-grid">{Array.from({ length: n }, (_, i) => <div key={i} className="sk-card"><span className="sk photo" /><span className="sk line" style={{ width: '80%' }} /><span className="sk line" style={{ width: '40%' }} /></div>)}</div></div>;
}
export function SkeletonPage() {
  return <div className="wrap narrow" style={{ paddingTop: 24 }} aria-busy="true"><Sr /><span className="sk title" /><div className="sk-card" style={{ padding: 20 }}>{[90, 70, 85, 60].map((w) => <span key={w} className="sk line" style={{ width: `${w}%` }} />)}<span className="sk btn-ph" /></div></div>;
}
export function SkeletonTable({ rows = 8 }: { rows?: number }) {
  return <div aria-busy="true"><Sr /><span className="sk title" />{Array.from({ length: rows }, (_, i) => <span key={i} className="sk row" />)}</div>;
}
/** The brand loader: the door mark opening. For the few waits with no page shape (a redirect, a sign-in hand-off). */
export function BrandLoader({ label = 'Opening the door' }: { label?: string }) {
  return <div className="loader" role="status"><svg viewBox="0 0 64 64" aria-hidden="true"><rect x="14" y="8" width="36" height="50" rx="4" fill="none" stroke="var(--ink)" strokeWidth="3.5" /><rect className="door" x="16" y="10" width="32" height="46" rx="2" fill="var(--amber)" /></svg><span>{label}</span></div>;
}
