import { registerRootComponent } from 'expo';

import App from './App';
import { installFontScaleSim } from './src/dev/fontScaleSim';

// Dev web builds only: `?fs=1.3` simulates a large phone font size (src/dev/fontScaleSim.ts).
installFontScaleSim();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
