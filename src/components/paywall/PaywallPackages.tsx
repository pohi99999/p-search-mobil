import React from 'react';
import { Platform, View, StyleSheet } from 'react-native';
import { Card, Text, Button } from 'react-native-paper';
import { PurchasesPackage } from 'react-native-purchases';
import { formatIntroOffer } from '../../lib/introOffer';
import { packageDescription, packageLabel } from '../../lib/packageLabel';
import { tokens } from '../../config/tokens';

interface PaywallPackagesProps {
  packages: PurchasesPackage[];
  purchasing: boolean;
  handlePurchase: (pkg: PurchasesPackage) => void;
  /** False once the user had the trial: the store's intro price is not offered then (Kenshin #314 buys the base plan). */
  showIntroOffer?: boolean;
}

/**
 * The card without store packages. On the web that is the normal state (nothing is sold there), and "jelenleg nem
 * elérhető" read as a fault (round 12-10, A2). The purchase shows on the web through the server's mirror of it.
 */
export function noPackagesText(platform: string = Platform.OS): { title: string; text: string } {
  return platform === 'web'
    ? {
        title: 'Előfizetni a mobilappban tudsz',
        text: 'Ha ott ugyanezzel a fiókkal előfizetsz, a Pro itt, a weben is bekapcsol.',
      }
    : {
        title: 'Az előfizetés jelenleg nem elérhető',
        text: 'A Pro csomag megvásárlása egyelőre nincs bekapcsolva ebben a verzióban. Amint elérhetővé válik, itt fogod látni a részleteket.',
      };
}

export const PaywallPackages = ({ packages, purchasing, handlePurchase, showIntroOffer = true }: PaywallPackagesProps) => {
  return (
    <View style={styles.packagesContainer}>
      {packages.length === 0 ? (
        // Nincs valós bolti termék (a RevenueCat még nincs konfigurálva, vagy az
        // ajánlat nem szinkronizált). Ilyenkor NEM hirdetünk árat, csomagnevet vagy
        // próbaidőt: az megvehetetlen termékre tett konkrét ígéret lenne. Ez egy
        // normál, átmeneti állapot, nem hibaüzenet.
        <Card style={styles.packageCard} mode="elevated">
          <Card.Content style={styles.packageContent}>
            <Text variant="titleMedium" style={styles.unavailableTitle}>
              {noPackagesText().title}
            </Text>
            <Text variant="bodyMedium" style={styles.unavailableDesc}>
              {noPackagesText().text}
            </Text>
          </Card.Content>
        </Card>
      ) : (
        packages.map((pkg) => (
          <Card key={pkg.identifier} style={styles.packageCard} mode="elevated">
            <Card.Content style={styles.packageContent}>
              {/* No "LEGNÉPSZERŰBB" badge: it sat on the first package without any data behind it (Péter 10518;
                  an unsupported claim on a paywall is also a Play policy risk). Packages, prices and order unchanged. */}
              {/* Own labels: the store title is the raw Play product name with the
                  package id and review state, never shown to the user. */}
              <Text variant="titleLarge" style={styles.packageName}>
                {packageLabel(pkg)}
              </Text>
              <Text variant="bodyMedium" style={styles.packageDesc}>
                {packageDescription(pkg)}
              </Text>
              <Text variant="headlineMedium" style={styles.packagePrice}>
                {pkg.product.priceString}
              </Text>
              {showIntroOffer && formatIntroOffer(pkg.product) ? (
                <Text variant="bodyMedium" style={styles.introOffer}>
                  {formatIntroOffer(pkg.product)}
                </Text>
              ) : null}
            </Card.Content>
            <Card.Actions style={styles.cardActions}>
              <Button
                mode="contained"
                style={styles.purchaseButton}
                contentStyle={styles.purchaseButtonContent}
                disabled={purchasing}
                onPress={() => handlePurchase(pkg)}
              >
                Előfizetés indítása
              </Button>
            </Card.Actions>
          </Card>
        ))
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  packagesContainer: {
    width: '100%',
    alignItems: 'center',
  },
  packageCard: {
    width: '100%',
    backgroundColor: tokens.surface,
    borderRadius: 16,
    elevation: 4,
    shadowColor: tokens.heading,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    borderWidth: 1,
    borderColor: tokens.line,
    marginBottom: 16,
    overflow: 'hidden',
  },
  packageContent: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  packageName: {
    fontWeight: 'bold',
    color: tokens.heading,
    marginBottom: 4,
  },
  packageDesc: {
    color: tokens.ink3,
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 12,
  },
  packagePrice: {
    fontWeight: 'bold',
    color: tokens.good,
  },
  // Card [I]: the intro price was #FF6F00, 2.79:1 on white; #BF360C keeps the orange and is 5.60:1.
  introOffer: {
    color: tokens.warn,
    fontWeight: 'bold',
    textAlign: 'center',
    marginTop: 6,
  },
  unavailableTitle: {
    fontWeight: 'bold',
    color: tokens.heading,
    marginBottom: 8,
    textAlign: 'center',
  },
  unavailableDesc: {
    color: tokens.ink3,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  cardActions: {
    justifyContent: 'center',
    paddingBottom: 16,
  },
  purchaseButton: {
    width: '90%',
    borderRadius: 12,
    backgroundColor: tokens.fill,
  },
  purchaseButtonContent: {
    paddingVertical: 6,
  },
});
