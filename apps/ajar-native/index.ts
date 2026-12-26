import { registerRootComponent } from 'expo';
import Constants from 'expo-constants';
import { startErrorReports } from '@almash/kit/native-app/problem';
import { getMessaging, setBackgroundMessageHandler } from '@react-native-firebase/messaging';
import { startVoice } from '@almash/kit/native-app/Speak';
import App from './App';
import { BASE, BUILD, getToken } from './src/session';
import { glance } from './src/glance';

// before anything draws: an error never closes the app and is sent to the site's error list
startErrorReports({ url: 'https://ajar.rent/api/client-error', version: Constants.expoConfig?.version ?? 'dev' });
// "Speak instead of typing" and "Fill by voice" for a person who is signed in (REQ-112)
startVoice({ base: BASE, name: 'Ajar', getToken, headers: () => BUILD });
// an alert that arrives while the app is closed also renews the widget and the card (REQ-120)
setBackgroundMessageHandler(getMessaging(), () => glance.run(true));

registerRootComponent(App);
