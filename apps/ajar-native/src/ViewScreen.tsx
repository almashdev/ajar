import { ViewScreen as KitViewScreen } from '@almash/kit/native-app/ViewScreen';
import { views } from './session';
import { go } from './nav';

// The one screen every website page and portal screen renders through (REQ-094): the kit's ViewScreen, wired to Ajar.
export function ViewScreen({ path }: { path: string }) {
  return <KitViewScreen path={path} views={views} go={go} />;
}
