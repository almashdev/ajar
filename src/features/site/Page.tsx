import { JsonLd, Crumbs } from './parts';
import { CategoryBar } from './CategoryBar';
import type { Node } from '@almash/kit/src/seo/jsonld.ts';

// A plain content page: breadcrumbs, one h1, its JSON-LD.
export function Page({ title, path, lead, nodes, children, wide = false }: { title: string; path: string; lead?: React.ReactNode; nodes?: Array<Node | null>; children: React.ReactNode; wide?: boolean }) {
  const trail = [['Home', '/'], [title]] as const;
  return (
    <div className={`wrap ${wide ? '' : 'narrow'}`}>
      <JsonLd trail={trail} path={path} nodes={nodes} />
      <Crumbs trail={trail} />
      <CategoryBar />
      <h1>{title}</h1>
      {lead ? <p className="muted" style={{ fontSize: '1.1rem' }}>{lead}</p> : null}
      {children}
    </div>
  );
}
