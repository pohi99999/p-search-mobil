import React, { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { DarkTheme, DefaultTheme, NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { EmailConfirmationGate } from './src/components/EmailConfirmationGate';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ActivityIndicator, Provider as PaperProvider } from 'react-native-paper';
import { appTheme, navigationColors } from './src/config/theme';
import { linking } from './src/config/linking';
import { tokens } from './src/config/tokens';
import { useFonts } from 'expo-font';
import { APP_FONT_FILES } from './src/config/fonts';
import { Session } from '@supabase/supabase-js';
import mobileAds from 'react-native-google-mobile-ads';
import { adsOn } from './src/config/ads';
import * as Sentry from '@sentry/react-native';
import { supabase } from './src/lib/supabase';
import { SENTRY_DSN } from './src/config/env';
import { logger } from './src/utils/logger';
import { rememberSignedIn } from './src/lib/signedInBefore';

import { AuthScreen } from './src/screens/AuthScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { OnboardingScreen } from './src/screens/OnboardingScreen';
import { PaywallScreen } from './src/screens/PaywallScreen';
import { ActionPlanScreen } from './src/screens/ActionPlanScreen';
import { CopilotChatScreen } from './src/screens/CopilotChatScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { DocumentUploadScreen } from './src/screens/DocumentUploadScreen';
import { GrantDetailScreen } from './src/screens/GrantDetailScreen';
import { FollowedGrantsScreen } from './src/screens/FollowedGrantsScreen';
import { AllGrantsScreen } from './src/screens/AllGrantsScreen';
import { BillingProvider } from './src/context/BillingContext';
import { ProfileProvider } from './src/context/ProfileContext';
import { WebNotifier } from './src/components/WebNotifier';
import { WebFrame } from './src/components/WebFrame';
import { withMenuBesideEdit, withSideMenu, withTabBar } from './src/components/withTabBar';
import { MENU_ROUTES, menuRouteName } from './src/components/SideMenu';
import { useLayoutMode } from './src/lib/layoutMode';
import { screenFrameLayout } from './src/components/ScreenFrame';

import type { RootStackParamList } from './src/types/navigation';
import { SCREEN_TITLES } from './src/config/screenTitles';

// Csak akkor inicializáljuk, ha van beállított DSN -- e nélkül a Sentry
// hívások (logger.ts-en keresztül) biztonságosan no-op-ok maradnak.
if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    tracesSampleRate: 0.2,
  });
}

const Stack = createNativeStackNavigator<RootStackParamList>();

// Feature 5 (Péter 20014, 12-05): the four main screens with the bottom tab bar on a phone (module level, so the
// wrapped components keep their identity between renders).
const HomeTab = withTabBar(HomeScreen, 'Home');
const FollowedTab = withTabBar(FollowedGrantsScreen, 'FollowedGrants');
const DocumentsTab = withTabBar(DocumentUploadScreen, 'DocumentUpload');
const SettingsTab = withTabBar(SettingsScreen, 'Settings');
const PlanBesideMenu = withSideMenu(ActionPlanScreen, true);
const ChatBesideMenu = withSideMenu(CopilotChatScreen);
const AllGrantsBesideMenu = withSideMenu(AllGrantsScreen);
const PaywallBesideMenu = withSideMenu(PaywallScreen);
const CompanyBesideMenu = withMenuBesideEdit(OnboardingScreen);

// The full colour scheme lives in src/config/theme.ts (round 6: no MD3 default purple, the brand blue AA as text).
const theme = appTheme;
// The navigator's own colours (the page behind a screen transition) from the same tokens, so no white flash in dark.
const navigationTheme = { ...(appTheme.dark ? DarkTheme : DefaultTheme), colors: navigationColors };

export default function App() {
  // Fraunces + Inter (src/config/fonts.ts). Not awaited: the first frame uses the system font, so a font that fails to
  // load can never keep the app on a blank screen.
  useFonts(APP_FONT_FILES);
  const [session, setSession] = useState<Session | null>(null);
  // Web: the navigator reads the address once, when it mounts. Until the stored session is read it knows the sign-in
  // screen only, and the address of every other screen would be lost on a refresh.
  const [sessionRead, setSessionRead] = useState(Platform.OS !== 'web');
  // Feature 6 (12-05): the web frame widens on the home screen only (its list and details side by side).
  const navigationRef = useNavigationContainerRef<RootStackParamList>();
  const [routeName, setRouteName] = useState<string | undefined>(undefined);
  // Round 12-10: a main screen beside the side menu fills the window; the menu stands at its left edge.
  const layout = useLayoutMode();
  const syncRoute = () => setRouteName(menuRouteName(navigationRef.getCurrentRoute()));

  useEffect(() => {
    // MobileAds SDK inicializálása biztonságosan try-catch blokkban
    if (adsOn()) {
      try {
        mobileAds()
          .initialize()
          .catch(error => {
            // Csendben elkapjuk a hibát, hogy ne omoljon össze az app
            logger.warn('Failed to initialize Mobile Ads SDK:', error);
          });
      } catch (error) {
        logger.warn('Synchronous error during Mobile Ads SDK initialization:', error);
      }
    }

    supabase.auth
      .getSession()
      .then(({ data: { session } }) => setSession(session))
      .catch((error) => logger.warn('The stored session could not be read:', error))
      .finally(() => setSessionRead(true));

    supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      // Every way in passes here (the form, the confirmation link, a kept session), so the mark is set in one place.
      if (session) void rememberSignedIn();
    });
  }, []);

  return (
    <BillingProvider>
      <ProfileProvider>
        <PaperProvider theme={theme}>
        <EmailConfirmationGate>
        {sessionRead ? (
        <NavigationContainer ref={navigationRef} linking={Platform.OS === 'web' ? linking : undefined} theme={navigationTheme} onReady={syncRoute} onStateChange={syncRoute}>
          <WebFrame wide={routeName === 'Home'} full={!session?.user || (layout === 'wide' && MENU_ROUTES.includes(routeName ?? ''))}>
          <Stack.Navigator screenOptions={{ headerShown: false }} screenLayout={screenFrameLayout}>
            {session && session.user ? (
              <>
                <Stack.Screen name="Home" component={HomeTab} options={{ title: SCREEN_TITLES.Home }} />
                <Stack.Screen name="Onboarding" component={CompanyBesideMenu} options={{ title: SCREEN_TITLES.Onboarding }} />
                <Stack.Screen name="Paywall" component={PaywallBesideMenu} options={{ presentation: 'modal', title: SCREEN_TITLES.Paywall }} />
                <Stack.Screen name="Settings" component={SettingsTab} options={{ title: SCREEN_TITLES.Settings }} />
                <Stack.Screen name="DocumentUpload" component={DocumentsTab} options={{ title: SCREEN_TITLES.DocumentUpload }} />
                <Stack.Screen name="GrantDetail" component={GrantDetailScreen} options={{ title: SCREEN_TITLES.GrantDetail }} />
                <Stack.Screen name="ActionPlan" component={PlanBesideMenu} options={{ title: SCREEN_TITLES.ActionPlan }} />
                <Stack.Screen name="CopilotChat" component={ChatBesideMenu} options={{ title: SCREEN_TITLES.CopilotChat }} />
                <Stack.Screen name="FollowedGrants" component={FollowedTab} options={{ title: SCREEN_TITLES.FollowedGrants }} />
                <Stack.Screen name="AllGrants" component={AllGrantsBesideMenu} options={{ title: SCREEN_TITLES.AllGrants }} />
              </>
            ) : (
              // Its own layout: the night-blue panel runs up behind the status bar, so the screen takes the inset itself.
              <Stack.Screen name="Auth" component={AuthScreen} options={{ title: SCREEN_TITLES.Auth }} layout={({ children }) => children} />
            )}
          </Stack.Navigator>
          </WebFrame>
        </NavigationContainer>
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.bg }}>
            <ActivityIndicator size="large" color={tokens.accentInk} accessibilityLabel="Betöltés" />
          </View>
        )}
        </EmailConfirmationGate>
        <WebNotifier />
        </PaperProvider>
      </ProfileProvider>
    </BillingProvider>
  );
}
