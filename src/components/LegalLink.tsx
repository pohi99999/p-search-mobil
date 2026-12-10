import React from 'react';
import { Linking, Platform, type StyleProp, type TextStyle } from 'react-native';
import { Text } from 'react-native-paper';
import { logger } from '../utils/logger';

interface Props {
  url: string;
  children: string;
  variant?: React.ComponentProps<typeof Text>['variant'];
  style?: StyleProp<TextStyle>;
  testID?: string;
}

/**
 * A link to one of the legal pages, alone or inside a sentence. On the web it is a real `<a href>`: react-native-web
 * leaves Enter on a "link" role to the browser, so one without an address opened on a click only (round 12-10,
 * measured: none of the four on the sign-in screen opened from the keyboard).
 */
export function LegalLink({ url, ...text }: Props) {
  if (Platform.OS === 'web') {
    // href and hrefAttrs are react-native-web's own props. No onPress beside them: it would open the page twice.
    const web = { href: url, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } };
    return <Text {...text} {...web} />;
  }
  return (
    <Text
      {...text}
      accessibilityRole="link"
      onPress={() => {
        Linking.openURL(url).catch((err) => logger.error('A jogi oldal nem nyílt meg:', err));
      }}
    />
  );
}
