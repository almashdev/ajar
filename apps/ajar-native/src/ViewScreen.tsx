import { ViewScreen as KitViewScreen } from '@almash/kit/native-app/ViewScreen';
import { createUpload } from '@almash/kit/native-app/files';
import Constants from 'expo-constants';
import { getToken, views } from './session';
import { go } from './nav';

const extra = (Constants.expoConfig?.extra ?? {}) as { apiBase?: string; build?: number };
// a form with a picked file (staff evidence, catalog photos, investor documents) goes as multipart
const upload = createUpload({ base: extra.apiBase ?? 'https://ajar.rent/api/m/v1', getToken, headers: () => ({ 'x-ajar-build': String(extra.build ?? 1) }) });

// The one screen every website page and portal screen renders through (REQ-094): the kit's ViewScreen, wired to Ajar.
export function ViewScreen({ path }: { path: string }) {
  return <KitViewScreen path={path} views={views} go={go} upload={upload} />;
}
