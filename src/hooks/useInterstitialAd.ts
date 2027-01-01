import { logger } from '../utils/logger';
import { useEffect, useRef, useState } from 'react';
import { InterstitialAd, AdEventType } from 'react-native-google-mobile-ads';
import { useBilling } from '../context/BillingContext';
import { adsOn } from '../config/ads';
import { INTERSTITIAL_AD_UNIT_ID } from '../config/env';

export const useInterstitialAd = () => {
  // Not known whether the account is Pro: no ad for somebody who may have paid not to see one.
  const { isPro: pro, unknown } = useBilling();
  const isPro = pro || unknown;
  const [isLoaded, setIsLoaded] = useState(false);
  const adInstanceRef = useRef<InterstitialAd | null>(null);
  const onAdFinishedRef = useRef<(() => void) | null>(null);
  const unsubscribesRef = useRef<(() => void)[]>([]);

  // Hirdetés létrehozása és betöltése
  const loadAd = () => {
    // Csak bekapcsolt hirdetésnél, Androidon töltünk interstitialt (adsOn); Pro-nak soha.
    if (isPro || !adsOn()) return;

    // Clear and call previous unsubscribes
    unsubscribesRef.current.forEach((unsub) => unsub());
    unsubscribesRef.current = [];

    setIsLoaded(false);

    const interstitial = InterstitialAd.createForAdRequest(INTERSTITIAL_AD_UNIT_ID, {
      requestNonPersonalizedAdsOnly: true,
    });

    const unsubscribeLoaded = interstitial.addAdEventListener(AdEventType.LOADED, () => {
      setIsLoaded(true);
    });

    const unsubscribeClosed = interstitial.addAdEventListener(AdEventType.CLOSED, () => {
      if (onAdFinishedRef.current) {
        onAdFinishedRef.current();
        onAdFinishedRef.current = null;
      }
      setIsLoaded(false);
      // Következő hirdetés előtöltése a háttérben
      loadAd();
    });

    // Ha hiba történik betöltéskor vagy megjelenítéskor, ne ragadjon be az app
    const unsubscribeError = interstitial.addAdEventListener(AdEventType.ERROR, (error) => {
      logger.error('Interstitial ad encountered an error:', error);
      setIsLoaded(false);
      if (onAdFinishedRef.current) {
        onAdFinishedRef.current();
        onAdFinishedRef.current = null;
      }
    });

    unsubscribesRef.current.push(unsubscribeLoaded, unsubscribeClosed, unsubscribeError);

    interstitial.load();
    adInstanceRef.current = interstitial;
  };

  useEffect(() => {
    loadAd();
    return () => {
      // Takarítás (Clean-up)
      unsubscribesRef.current.forEach((unsub) => unsub());
      unsubscribesRef.current = [];
      adInstanceRef.current = null;
    };
    // loadAd szándékosan nincs a dependency array-ben: minden render újradefiniálja,
    // és a belső CLOSED listener önmagát rekurzívan hívja (előtöltés) — useCallback-ba
    // csomagolva ez "accessed before declared" lint hibát okozna a rekurzív self-call miatt,
    // ténylegesen viselkedésbeli különbség nélkül.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPro]);

  const showAdIfAvailable = (onAdFinished: () => void) => {
    // Ha Pro a felhasználó, nincs betöltve a hirdetés, vagy hiányzik az adInstance,
    // azonnal futtatjuk a callbacket, hogy ne akadjon el a felhasználói élmény.
    if (isPro || !isLoaded || !adInstanceRef.current) {
      onAdFinished();
    } else {
      onAdFinishedRef.current = onAdFinished;
      adInstanceRef.current.show().catch((error) => {
        logger.error('Failed to present interstitial ad:', error);
        // Hiba esetén is azonnal továbblépünk
        onAdFinished();
      });
    }
  };

  return {
    showAdIfAvailable,
    isLoaded,
  };
};
