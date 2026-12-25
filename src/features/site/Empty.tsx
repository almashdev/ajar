// Nothing here yet: the open jar, one line on what will appear, and the way to start.
export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="empty">
      <svg viewBox="0 0 120 96" width="120" height="96" fill="none" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <ellipse cx="60" cy="88" rx="44" ry="5" fill="var(--sand)" stroke="none" />
        <path d="M42 34v5c-8 4-12 11-12 20v14c0 8 6 13 13 13h34c7 0 13-5 13-13V59c0-9-4-16-12-20v-5z" fill="var(--card)" />
        <path d="M30 66h60v7c0 8-6 13-13 13H43c-7 0-13-5-13-13z" fill="var(--amber-soft)" stroke="none" /><path d="M42 34v5c-8 4-12 11-12 20v14c0 8 6 13 13 13h34c7 0 13-5 13-13V59c0-9-4-16-12-20v-5" />
        <path d="M38 30l44-12" stroke="var(--amber)" strokeWidth="6" />
      </svg>
      <p className="empty-t">{title}</p>
      {children ? <div className="muted">{children}</div> : null}
      {action ? <p className="row" style={{ justifyContent: 'center' }}>{action}</p> : null}
    </div>
  );
}
