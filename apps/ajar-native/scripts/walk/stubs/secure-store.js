// The walk only: the Keychain does not exist in a browser, so the walk keeps values in localStorage.
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 1;
export const getItemAsync = async (k) => localStorage.getItem(k);
export const setItemAsync = async (k, v) => { localStorage.setItem(k, v); };
export const deleteItemAsync = async (k) => { localStorage.removeItem(k); };
