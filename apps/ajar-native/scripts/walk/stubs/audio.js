// A microphone for the walk: it records nothing, and the test site says the words.
export const RecordingPresets = { HIGH_QUALITY: {} };
export const requestRecordingPermissionsAsync = async () => ({ granted: true });
export const setAudioModeAsync = async () => {};
const recorder = { uri: 'blob:x', prepareToRecordAsync: async () => {}, record() {}, stop: async () => {} };
export const useAudioRecorder = () => recorder;
