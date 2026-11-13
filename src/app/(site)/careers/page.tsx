import { pageMeta } from '@almash/kit/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { boot, setting } from '@/server/site';
import { openRoles } from '@/integrations/hub';

// Careers syncs from the central hub: only Ajar's open roles, in Ajar's branding; every Apply button opens the
// central Almash application with the role chosen. No applicant data lives here, and no JobPosting markup (the
// central careers site carries the one posting per job).
export const generateMetadata = () => pageMeta(SITE, { title: 'Careers at Ajar: open roles', description: 'Open roles at Ajar, the marketplace to rent anything from people nearby. Apply through the central Almash careers site.', path: '/careers' });
export default async function Careers() {
  const [b, feed] = await Promise.all([boot(), openRoles()]);
  const apply = setting(b, 'careers_apply_base', 'https://almash.ca/careers/apply');
  return (
    <Page title="Careers at Ajar" path="/careers" lead="Help people share what they own. Ajar is part of Almash, and hiring for every Almash brand runs through one careers site.">
      {feed.roles.length ? (
        <ul className="stack" style={{ listStyle: 'none', padding: 0 }} data-testid="roles">
          {feed.roles.map((r) => (
            <li key={r.id} className="card">
              <h2 style={{ marginTop: 0 }}>{r.title}</h2>
              <p className="muted small">{[r.team, r.location, r.type].filter(Boolean).join(' · ')}</p>
              {r.summary ? <p>{r.summary}</p> : null}
              <a className="btn" href={`${apply}?role=${encodeURIComponent(r.id)}&biz=ajar`}>Apply for {r.title}</a>
            </li>
          ))}
        </ul>
      ) : (
        <div className="card"><p>{feed.reachable ? 'There are no open Ajar roles today.' : 'The list of open roles is loading from the Almash careers site.'} Shared roles across the Almash brands are listed centrally.</p>
          <p><a className="btn ghost" href="https://almash.ca/careers">See all roles at almash.ca/careers</a></p></div>
      )}
    </Page>
  );
}
