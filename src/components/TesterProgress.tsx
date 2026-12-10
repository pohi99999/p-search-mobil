import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon, Surface, Text, ProgressBar } from "react-native-paper";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { logger } from "../utils/logger";
import { BRAND_BLUE } from '../config/brand';
import { tokens } from '../config/tokens';

const STORAGE_KEY = "@beta_testing_days";
const REQUIRED_DAYS = 14;
// Feature 5 (Péter 20014, 12-05): the card folds to its header line; the choice is kept on the device.
export const COLLAPSED_KEY = "@beta_banner_collapsed";

export const TesterProgress: React.FC = () => {
  const [activeDays, setActiveDays] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    // Promise.resolve: a storage stub may answer synchronously.
    Promise.resolve(AsyncStorage.getItem(COLLAPSED_KEY))
      .then((v) => {
        if (v === "1") setCollapsed(true);
      })
      .catch(() => undefined);
  }, []);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    Promise.resolve(AsyncStorage.setItem(COLLAPSED_KEY, next ? "1" : "0")).catch(() => undefined);
  };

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
  // "B) Idővonal" (Marveen 10667): once the 14 days are done the card leaves the home screen. Péter's phone still showed
  // it open at 14/14, above the list, with nothing left to do.
  if (isCompleted) return null;

  return (
    <Surface style={styles.container} elevation={1}>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={`Béta tesztelőknek: ${daysCount}/${REQUIRED_DAYS} nap aktív. ${collapsed ? "Kinyitás" : "Összecsukás"}`}
        accessibilityState={{ expanded: !collapsed }}
        aria-expanded={!collapsed}
        style={styles.headerRow}
        testID="tester-progress-toggle"
      >
        <Text variant="labelMedium" style={styles.badge}>
          🧪 Béta tesztelőknek
        </Text>
        <View style={styles.headerEnd}>
          <Text variant="bodySmall" style={styles.daysText}>
            {daysCount}/{REQUIRED_DAYS} nap aktív
          </Text>
          <Icon source={collapsed ? "chevron-down" : "chevron-up"} size={20} color={tokens.accentInk} />
        </View>
      </Pressable>
      {collapsed ? null : (
      <>
      {/* Paper's ProgressBar is height: 100% on web (webContainer), so it grew to fill the card and pushed the
          description out of it. A fixed-height box gives the 100% a height to resolve against. */}
      <View style={styles.progressBox} testID="tester-progress-bar-box">
        <ProgressBar
          progress={progress}
          color={isCompleted ? tokens.good : BRAND_BLUE}
          style={styles.progressBar}
          accessibilityLabel={`Tesztelési napok: ${daysCount} a ${REQUIRED_DAYS}-ből`}
        />
      </View>

      <Text variant="bodySmall" style={styles.description}>
        {isCompleted
          ? "Köszönjük! Teljesítetted a 14 napos kötelező tesztelési fázist. 🎉"
          : `Lépj be naponta: még ${REQUIRED_DAYS - daysCount} nap a tesztből.`}
      </Text>
      </>
      )}
    </Surface>
  );
};

const styles = StyleSheet.create({
  // UX round 2026-12-03 (Lumen #4): the card took the top of the list on every visit; it is about half as tall now
  // (one short line instead of two, less padding), and the text is 12 px instead of 11.
  container: {
    paddingHorizontal: 12,
    paddingVertical: 2,
    marginHorizontal: 16,
    marginTop: 6,
    marginBottom: 6,
    borderRadius: 12,
    backgroundColor: tokens.surface,
    borderWidth: 1,
    borderColor: tokens.line,
  },
  // A 44 px tall target; the card folds to this line.
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    minHeight: 44,
  },
  headerEnd: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  badge: {
    fontWeight: "bold",
    color: tokens.heading,
  },
  daysText: {
    fontWeight: "bold",
    color: tokens.accentInk,
  },
  progressBox: {
    height: 6,
    marginBottom: 6,
  },
  progressBar: {
    height: 6,
    borderRadius: 3,
    backgroundColor: tokens.line,
  },
  // #616161 on white: 6.19:1 (#757575 was 4.6:1 at 11 px).
  description: {
    color: tokens.ink3,
    marginBottom: 8,
  },
});
