// The frame for sign-in and other private one-form pages (never indexed).
export function AuthShell({ title, lead, children }: { title: string; lead?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="wrap" style={{ maxWidth: 480, paddingTop: 28 }}>
      <h1>{title}</h1>
      {lead ? <p className="muted">{lead}</p> : null}
      <div className="card stack">{children}</div>
    </div>
  );
}
export const privateMeta = (title: string) => ({ title: `${title} | Ajar`, robots: { index: false, follow: false } });
