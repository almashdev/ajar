import { registerRootComponent } from 'expo';
import Constants from 'expo-constants';
import { startErrorReports } from '@almash/kit/native-app/problem';
import { getMessaging, setBackgroundMessageHandler } from '@react-native-firebase/messaging';
import App from './App';
import { glance } from './src/glance';

// before anything draws: an error never closes the app and is sent to the site's error list
startErrorReports({ url: 'https://ajar.rent/api/client-error', version: Constants.expoConfig?.version ?? 'dev' });
// an alert that arrives while the app is closed also renews the widget and the card (REQ-120)
setBackgroundMessageHandler(getMessaging(), () => glance.run(true));

registerRootComponent(App);
