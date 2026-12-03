import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Surface, Text, ProgressBar } from "react-native-paper";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { logger } from "../utils/logger";
import { BRAND_BLUE } from '../config/brand';

const STORAGE_KEY = "@beta_testing_days";
const REQUIRED_DAYS = 14;

export const TesterProgress: React.FC = () => {
  const [activeDays, setActiveDays] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const trackActivity = async () => {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        const daysList: string[] = stored ? JSON.parse(stored) : [];

        // Ma dátuma YYYY-MM-DD formátumban
        const today = new Date().toISOString().split("T")[0];

        // Ha a mai nap még nem szerepel a listában, hozzáadjuk
        if (!daysList.includes(today)) {
          daysList.push(today);
          await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(daysList));
        }

        setActiveDays(daysList);
      } catch (err) {
        logger.error('Error tracking beta testing progress:', err);
      } finally {
        setLoading(false);
      }
    };

    trackActivity();
  }, []);

  if (loading) {
    return null;
  }

  const daysCount = Math.min(activeDays.length, REQUIRED_DAYS);
  const progress = daysCount / REQUIRED_DAYS;
  const isCompleted = daysCount >= REQUIRED_DAYS;

  return (
    <Surface style={styles.container} elevation={1}>
      <View style={styles.headerRow}>
        <Text variant="labelMedium" style={styles.badge}>
          🧪 Béta tesztelőknek
        </Text>
        <Text variant="bodySmall" style={styles.daysText}>
          {daysCount}/{REQUIRED_DAYS} nap aktív
        </Text>
      </View>

      {/* Paper's ProgressBar is height: 100% on web (webContainer), so it grew to fill the card and pushed the
          description out of it. A fixed-height box gives the 100% a height to resolve against. */}
      <View style={styles.progressBox} testID="tester-progress-bar-box">
        <ProgressBar
          progress={progress}
          color={isCompleted ? "#4CAF50" : BRAND_BLUE}
          style={styles.progressBar}
          accessibilityLabel={`Tesztelési napok: ${daysCount} a ${REQUIRED_DAYS}-ből`}
        />
      </View>

      <Text variant="bodySmall" style={styles.description}>
        {isCompleted
          ? "Köszönjük! Teljesítetted a 14 napos kötelező tesztelési fázist. 🎉"
          : `Lépj be naponta: még ${REQUIRED_DAYS - daysCount} nap a tesztből.`}
      </Text>
    </Surface>
  );
};

const styles = StyleSheet.create({
  // UX round 2026-12-03 (Lumen #4): the card took the top of the list on every visit; it is about half as tall now
  // (one short line instead of two, less padding), and the text is 12 px instead of 11.
  container: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginHorizontal: 16,
    marginTop: 6,
    marginBottom: 6,
    borderRadius: 12,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#E8EAF6",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  badge: {
    fontWeight: "bold",
    color: "#1A237E",
  },
  daysText: {
    fontWeight: "bold",
    color: "#5C6BC0",
  },
  progressBox: {
    height: 6,
    marginBottom: 6,
  },
  progressBar: {
    height: 6,
    borderRadius: 3,
    backgroundColor: "#E8EAF6",
  },
  // #616161 on white: 6.19:1 (#757575 was 4.6:1 at 11 px).
  description: {
    color: "#616161",
  },
});
