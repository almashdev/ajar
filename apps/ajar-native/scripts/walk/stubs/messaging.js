// The walk only: no Firebase in a browser.
const off = () => () => {};
const stub = () => ({ registerDeviceForRemoteMessages: async () => {}, getToken: async () => 'walk', onTokenRefresh: off, onMessage: off, onNotificationOpenedApp: off, getInitialNotification: async () => null });
export default stub;
