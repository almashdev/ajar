import { Share, View } from 'react-native';
import { ViewScreen } from '../ViewScreen';
import { split } from '../path';
import { Button, useTheme } from '../ui';
import { space } from '../theme';

// A listing: the server's view (photos, prices, the rent request, reviews), with the phone's share sheet.
export function Listing({ path }: { path: string }) {
  const { c } = useTheme();
  const url = `https://ajar.rent${split(path).path}`;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1 }}><ViewScreen path={path} /></View>
      <View style={{ padding: space.s }}><Button kind="quiet" title="Share" onPress={() => Share.share({ message: url, url })} /></View>
    </View>
  );
}
