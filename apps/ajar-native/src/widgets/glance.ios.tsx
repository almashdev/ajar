import { createWidget } from 'expo-widgets';
// a file path on purpose: the script that builds the widget's first look reads files, never packages (kit src/glance/README.md)
import { HomeIos } from '../../node_modules/@almash/kit/src/native-app/rn/glance/home-ios.tsx';
import { firstProps } from '../../node_modules/@almash/kit/src/native-app/rn/glance/first.ts';
import { look } from './look';
export default createWidget('Glance', HomeIos, firstProps(look));
