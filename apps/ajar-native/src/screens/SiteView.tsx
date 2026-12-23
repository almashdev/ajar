import { ViewScreen } from '../ViewScreen';

// Every page drawn from its server view (src/server/mobile-views in the site): the content pages, search, sign-in and
// sign-up, the emailed-link pages. One component; the server view decides what is on the page.
export const SiteView = ({ path }: { path: string }) => <ViewScreen path={path} />;
