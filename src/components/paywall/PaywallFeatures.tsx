import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import { Card, List } from 'react-native-paper';
import { adsOn } from '../../config/ads';
import { tokens } from '../../config/tokens';
import { FREE_DAILY_COPILOT_MESSAGES, FREE_DAILY_SEARCHES } from '../../lib/planLimits';

/** The feature titles' blue (#1565C0, 5.75:1 on white). */
const ICON_COLOR = tokens.accentInk;

/**
 * What Pro gives in searches and questions, in the words of the comparison table above the list (owner, Telegram
 * 22817). One wording for the feature's title here and for the Pro row of the Settings: "korlátlan keresés" said more
 * than the table (a new search comes when the company's data change), and "Copilot" is "AI-segítő" there.
 * The hyphen of "AI-segítőhöz" is the non-breaking one (U+2011, in Inter): at 360 px the line broke after "AI-".
 */
export const PRO_SEARCH_AND_QUESTIONS = 'új keresés, ahányszor módosítod a cégprofilod, és korlátlan kérdés az AI\u2011segítőhöz';

/** The free account's share of the same, with the numbers of the limits (planLimits, the server's caps). */
export const FREE_SEARCH_AND_QUESTIONS = `Ingyen naponta ${FREE_DAILY_SEARCHES} keresés és ${FREE_DAILY_COPILOT_MESSAGES} kérdés jár.`;

const sentenceCase = (text: string) => text.charAt(0).toLocaleUpperCase('hu-HU') + text.slice(1);

/** The Pro features, the strongest first. */
export const PAYWALL_FEATURES: { icon: string; title: string; description: string }[] = [
  {
    icon: 'file-document-edit-outline',
    title: 'Akcióterv és pályázati dokumentum',
    description: 'Az AI lépésenkénti felkészülési tervet és dokumentum-vázlatot készít a kiválasztott pályázathoz, PDF-ben letölthetően.',
  },
  {
    icon: 'calendar-sync',
    title: 'Napi automatikus figyelés',
    description: 'Az AI akár naponta lefuttatja a keresést a cégednek, így nem maradsz le az új kiírásokról. Ingyen hetente.',
  },
  {
    icon: 'magnify',
    title: sentenceCase(PRO_SEARCH_AND_QUESTIONS),
    description: FREE_SEARCH_AND_QUESTIONS,
  },
  {
    icon: 'advertisements-off',
    title: 'Hirdetésmentesség',
    description: 'Tiszta, reklám nélküli felület.',
  },
];

/**
 * The features shown on this platform. "Hirdetésmentesség" only where the free plan has ads (adsOn: on Android, once
 * turned on); elsewhere a free user sees none either (Ellenőr 10173, Marveen 10249, 13878).
 */
export function paywallFeatures(platform: string = Platform.OS) {
  return PAYWALL_FEATURES.filter((f) => f.icon !== 'advertisements-off' || adsOn(platform));
}

export const FEATURE_TITLE_LINES = 6;

export const PaywallFeatures = () => {
  return (
    <Card style={styles.featureCard} mode="outlined">
      <Card.Content>
        {/* Only what the app really does (owner-approved text, Telegram 6057, card bc8e4135). The descriptions
            may run to 8 lines: at 3 the Copilot one was cut on the phone (card a96dd8e2 #4).
            vc23 (Lumen L7): the app's own icons instead of emoji (an emoji looks different on every phone and
            stuck to the title without a space). The free/Pro line is Péter's (Telegram 17591, Marveen 8472):
            free finds, Pro keeps you on time and gets you to the submission; unlimited search is not the lead.
            The numbers are the server's caps (entitlement.ts, Kenshin's vc23 PR). No deadline reminder here
            until it ships. */}
        {paywallFeatures().map((f) => (
          <List.Item
            key={f.title}
            title={f.title}
            left={(props) => <List.Icon {...props} icon={f.icon} color={ICON_COLOR} />}
            titleStyle={styles.featureTitle}
            // 3, not 2: with the icon, "Akcióterv és pályázati dokumentum" needed 3 lines at 320 px and was cut (web).
            // 6 since the search title is a whole sentence (12-29): it takes 4 lines at 360 px, more at a larger font.
            titleNumberOfLines={FEATURE_TITLE_LINES}
            description={f.description}
            descriptionStyle={styles.featureDesc}
            descriptionNumberOfLines={8}
          />
        ))}
      </Card.Content>
    </Card>
  );
};

const styles = StyleSheet.create({
  featureCard: {
    width: '100%',
    marginBottom: 24,
    backgroundColor: tokens.surface,
    borderRadius: 16,
    borderColor: tokens.accentSoft,
    borderWidth: 1.5,
    elevation: 0,
  },
  featureTitle: {
    fontWeight: 'bold',
    fontSize: 16,
    color: tokens.accentInk,
  },
  featureDesc: {
    fontSize: 13,
    color: tokens.ink3,
    marginTop: 2,
  },
});
