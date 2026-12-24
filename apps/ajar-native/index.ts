import { registerRootComponent } from 'expo';
import Constants from 'expo-constants';
import { startErrorReports } from '@almash/kit/native-app/problem';
import App from './App';

// before anything draws: an error never closes the app and is sent to the site's error list
startErrorReports({ url: 'https://ajar.rent/api/client-error', version: Constants.expoConfig?.version ?? 'dev' });

registerRootComponent(App);
