// Metro configuration for Expo SDK 56.
//
// Purpose: redirect the native-only `react-native-google-mobile-ads`
// package to a web-safe stub (src/lib/mobileAdsWebStub.ts) when bundling
// for the "web" platform. The native package imports
// `codegenNativeComponent`, which Metro cannot resolve on web and fails
// the whole `npx expo export -p web` build otherwise.
// A phone gets the stub too while the ads are off (EXPO_PUBLIC_ADS_ON, see
// src/config/ads.ts): the native part is not in that package
// (package.json, expo.autolinking), so importing the real one would stop the app.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

const { resolveRequest: originalResolveRequest } = config.resolver;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const adsOn = platform !== 'web' && process.env.EXPO_PUBLIC_ADS_ON === 'true';
  if (!adsOn && moduleName === 'react-native-google-mobile-ads') {
    return {
      type: 'sourceFile',
      filePath: path.resolve(__dirname, 'src/lib/mobileAdsWebStub.ts'),
    };
  }

  if (originalResolveRequest) {
    return originalResolveRequest(context, moduleName, platform);
  }

  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
