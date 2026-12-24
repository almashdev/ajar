// The walk only: no Firebase in a browser.
const off = () => () => {};
export default () => ({ registerDeviceForRemoteMessages: async () => {}, getToken: async () => 'walk', onTokenRefresh: off, onMessage: off, onNotificationOpenedApp: off, getInitialNotification: async () => null });
