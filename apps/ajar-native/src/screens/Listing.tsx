import { Platform, Share, View } from 'react-native';
import { ViewScreen } from '../ViewScreen';
import { split } from '../path';
import { Button, useTheme } from '../ui';
import { space } from '../theme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// A listing: the server's view (photos, prices, the rent request, reviews), with the phone's share sheet.
export function Listing({ path }: { path: string }) {
  const { c } = useTheme(), inset = useSafeAreaInsets();
  const url = `https://ajar.rent${split(path).path}`;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1 }}><ViewScreen path={path} /></View>
      <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: space.s + inset.bottom, borderTopWidth: 1, borderColor: c.line, backgroundColor: c.card }}><Button kind="quiet" title="Share this item" onPress={() => Share.share(Platform.OS === 'ios' ? { url } : { message: url }).catch(() => {})} /></View>
    </View>
  );
}
