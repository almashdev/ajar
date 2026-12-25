// The walk only: alerts look allowed, nothing is shown.
export const AndroidImportance = { DEFAULT: 3, HIGH: 4 };
export const setNotificationHandler = () => {};
export const getPermissionsAsync = async () => ({ granted: false, canAskAgain: true });
export const requestPermissionsAsync = async () => ({ granted: false });
export const setNotificationChannelAsync = async () => {};
export const scheduleNotificationAsync = async () => '';
export const setBadgeCountAsync = async () => true;
export const addNotificationResponseReceivedListener = () => ({ remove() {} });
export const getLastNotificationResponse = () => null;
export const clearLastNotificationResponse = () => {};
