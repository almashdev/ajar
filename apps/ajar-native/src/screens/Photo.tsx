import { useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import type { CustomBlocks, Run } from '@almash/kit/native-app/Blocks';
import { Button, Note, P } from '../ui';
import { View } from 'react-native';
import { space } from '../theme';

// The `photo` block (REQ-094): a listing photo, an ID, or the item's condition at handover, from the camera or the
// library, sent to the view's act. The server reads the type and size from the bytes, as for the website.
function Photo({ label, act, params, front, run, busy }: { label: string; act: string; params: Record<string, string>; front: boolean; run: Run; busy: boolean }) {
  const [problem, setProblem] = useState<string | null>(null);
  async function pick(camera: boolean) {
    setProblem(null);
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return setProblem('Allow the camera in your phone settings, or choose a photo from the library.');
    const o: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, exif: false, ...(front ? { cameraType: ImagePicker.CameraType.front } : {}) };
    const r = await (camera ? ImagePicker.launchCameraAsync(o) : ImagePicker.launchImageLibraryAsync(o)).catch(() => null);
    if (!r) return setProblem('That photo could not be opened. Try another.');
    const a = r.canceled ? null : r.assets[0];
    if (!a) return;
    const mime = a.mimeType ?? 'image/jpeg';
    await run({ act, label, params }, { file: { picked: true, uri: a.uri, name: a.fileName ?? 'photo.jpg', mime, size: a.fileSize ?? new File(a.uri).size ?? 0 } });
  }
  return (
    <View style={{ gap: space.s }}>
      <P>{label}</P>
      <Button title="Take a photo" onPress={() => pick(true)} busy={busy} />
      <Button kind="quiet" title="Choose from the library" onPress={() => pick(false)} busy={busy} />
      {problem ? <Note kind="bad">{problem}</Note> : null}
    </View>
  );
}

export const photoBlocks: CustomBlocks = {
  photo: (p, { run, busy }) => <Photo label={String(p.label)} act={String(p.act)} params={(p.params ?? {}) as Record<string, string>} front={!!p.front} run={run} busy={busy} />
};
