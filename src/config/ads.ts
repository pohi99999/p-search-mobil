import { Platform } from 'react-native';

/**
 * Whether this build shows ads: off unless EXPO_PUBLIC_ADS_ON is exactly "true", and on Android only (there is no ad on
 * the web, and iOS is not a build target). Off, the ad SDK is not started, no ad is requested, and nothing in the app
 * says that Pro is free of ads, because the free plan is too.
 *
 * Turn it on only once the app asks for consent (card a73cda82): in the EU ads that are not personalised need it too.
 * Off, the package does not even hold the ad SDK or its permissions (app.config.js, package.json, metro.config.js).
 * The steps of the way back are in docs/RELEASE_CHECKLIST.md, section 4.
 * A function, not a constant, so a test can switch it; Expo inlines the value at build time either way.
 */
export function adsOn(platform: string = Platform.OS): boolean {
  return platform === 'android' && process.env.EXPO_PUBLIC_ADS_ON === 'true';
}
