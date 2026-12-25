import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { BugReport } from '@almash/kit/native-app/BugReport';
import { go } from '../nav';
import { split } from '../path';
import { sendBug, uploads } from '../uploads';
import { Screen } from '../ui';

/** The website's Report a bug for the team, about the screen it was opened from. Its pictures go up behind the person. */
export function BugReportScreen({ path }: { path: string }) {
  const page = new URLSearchParams(split(path).query).get('page') ?? '/staff';
  return (
    <Screen>
      <BugReport portal="staff" page={page} send={sendBug} uploads={uploads} context={{ app: Constants.expoConfig?.version ?? '', os: `${Platform.OS} ${Platform.Version ?? ''}` }} onMine={() => go('/staff/bug-reports')} mineHref="/staff/bug-reports" />
    </Screen>
  );
}
