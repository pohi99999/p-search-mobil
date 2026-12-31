import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from 'react-native-paper';
import { canShare, grantShareText, shareText } from '../../lib/shareGrant';
import { notify } from '../../lib/notify';
import type { Grant } from '../../types/database';
import { tokens } from '../../config/tokens';

export const SHARE_LABEL = 'Továbbküldöm';
export const COPY_LABEL = 'Szöveg másolása';
export const COPIED_LABEL = 'Kimásolva';
const COPIED_MS = 4000;

/** Hands the call on: the phone's or the browser's own share sheet, or a copied text where there is none. */
export function ShareGrantButton({ grant, sourceUrl }: { grant: Grant; sourceUrl: string | null }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const sharing = canShare();

  const press = async () => {
    const outcome = await shareText(grantShareText(grant, sourceUrl));
    if (outcome === 'copied') setCopied(true);
    if (outcome === 'failed') {
      notify('Hiba', sharing ? 'Nem sikerült megnyitni a megosztást. Próbáld újra.' : 'Nem sikerült kimásolni a szöveget. Próbáld újra.');
    }
  };

  return (
    // The live region says "Kimásolva": the label's change alone is silent for a screen reader.
    <View accessibilityLiveRegion="polite">
      <Button
        mode="text"
        icon={copied ? 'check' : sharing ? 'share-variant' : 'content-copy'}
        textColor={tokens.accentInk}
        onPress={() => void press()}
        contentStyle={styles.target44}
        testID="grant-detail-share"
      >
        {copied ? COPIED_LABEL : sharing ? SHARE_LABEL : COPY_LABEL}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({ target44: { minHeight: 44 } });
