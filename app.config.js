// app.json is the config; only the ads differ by build (EXPO_PUBLIC_ADS_ON, see src/config/ads.ts).
//
// Off, the ad SDK is not in the package at all: its config plugin is left out here, its native part in package.json
// (expo.autolinking.android.exclude), and metro.config.js gives the bundle a stub. The four ad permissions are blocked,
// so no other library can bring them in. The list in package.json cannot follow the switch by itself, and an app with
// only half of the SDK stops at its start, so a build where the two disagree stops here instead.
const { expo } = require('./package.json');

const AD_PACKAGE = 'react-native-google-mobile-ads';
const AD_PERMISSIONS = [
  'com.google.android.gms.permission.AD_ID',
  'android.permission.ACCESS_ADSERVICES_AD_ID',
  'android.permission.ACCESS_ADSERVICES_ATTRIBUTION',
  'android.permission.ACCESS_ADSERVICES_TOPICS',
];

module.exports = ({ config }) => {
  const on = process.env.EXPO_PUBLIC_ADS_ON === 'true';
  if (on === (expo?.autolinking?.android?.exclude ?? []).includes(AD_PACKAGE)) {
    throw new Error(`Ads are ${on ? 'on' : 'off'}: ${on ? 'take' : 'put'} ${AD_PACKAGE} ${on ? 'off' : 'on'} expo.autolinking.android.exclude in package.json`);
  }
  return {
    ...config,
    plugins: on ? config.plugins : config.plugins.filter((p) => (Array.isArray(p) ? p[0] : p) !== AD_PACKAGE),
    android: {
      ...config.android,
      blockedPermissions: [...config.android.blockedPermissions, ...(on ? [] : AD_PERMISSIONS)],
    },
  };
};
