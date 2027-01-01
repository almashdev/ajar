import { JsonLd, Crumbs } from './parts';
import { CategoryBar } from './CategoryBar';
import type { Node, Trail } from '@almash/kit/src/seo/jsonld.ts';

// A plain content page: breadcrumbs, one h1, its JSON-LD.
export function Page({ title, path, lead, parent, nodes, children, wide = false }: { title: string; path: string; parent?: Trail[number]; lead?: React.ReactNode; nodes?: Array<Node | null>; children: React.ReactNode; wide?: boolean }) {
  const trail: Trail = [['Home', '/'], ...(parent ? [parent] : []), [title]];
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
