import React from 'react';
import { StyleSheet } from 'react-native';
import { Text, Button, Surface } from 'react-native-paper';
import { lookedText, type SearchRunResult } from '../lib/searchSummary';
import { tokens } from '../config/tokens';

// Card [D] (review 2026-10-25): the empty home always showed a spinner and "Keresés folyamatban...", also when
// nothing ran and after a search that found nothing; texts: Stratéga (szovegek-stratega.md). Round 12-10 (A4): a
// running search is the funnel's (SearchFunnel), so two states are left here.
// 'hidden' (round 12-10): there are matches, and the user marked every one "Nem releváns".
export type HomeEmptyStateKind = 'never' | 'none' | 'hidden';

interface HomeEmptyStateProps {
  kind: HomeEmptyStateKind;
  /** A key profile field (TEÁOR, létszám, árbevétel, cél) is empty. */
  profileIncomplete?: boolean;
  onSearch: () => void;
  onEditProfile: () => void;
  /** vc23 (Lumen L3): the search just run in this session; its count replaces the "AI keresés kész" modal. */
  lastSearch?: SearchRunResult | null;
}

export function HomeEmptyState({ kind, profileIncomplete = false, onSearch, onEditProfile, lastSearch = null }: HomeEmptyStateProps) {
  if (kind === 'never') {
    return (
      <Surface style={styles.surface} elevation={2} testID="empty-never">
        <Text variant="titleLarge" style={styles.title}>
          Még nem kerestünk a cégednek
        </Text>
        <Text variant="bodyMedium" style={styles.body}>
          Indítsd el az első keresést: az AI a cégprofilod alapján kiválasztja a nyitott pályázatok közül a hozzád
          illőket.
        </Text>
        <Button mode="contained" onPress={onSearch} contentStyle={styles.target44} testID="empty-search">
          Keresés indítása
        </Button>
        {profileIncomplete ? (
          <>
            <Text variant="bodySmall" style={styles.note}>
              Minél több adatot adsz meg a cégedről, annál pontosabb a találat.
            </Text>
            <Button mode="text" onPress={onEditProfile} contentStyle={styles.target44} testID="empty-edit-profile">
              Cégprofil kiegészítése
            </Button>
          </>
        ) : null}
      </Surface>
    );
  }

  if (kind === 'hidden') {
    return (
      <Surface style={styles.surface} elevation={2} testID="empty-hidden">
        <Text variant="titleLarge" style={styles.title}>
          Minden találatot elrejtettél
        </Text>
        {lastSearch && lastSearch.candidatesConsidered > 0 ? (
          <Text variant="bodyMedium" style={styles.looked} testID="empty-hidden-looked">
            {`${lookedText(lastSearch.candidatesConsidered)}.`}
          </Text>
        ) : null}
        <Text variant="bodyMedium" style={styles.body}>
          Az Elrejtettek között megtalálod őket, és bármelyiket visszahozhatod. Ha pontosítod a cégprofilodat, a
          következő keresés jobban eltalálja, mit keresel.
        </Text>
        <Button mode="contained" onPress={onEditProfile} contentStyle={styles.target44} testID="empty-edit-profile">
          Cégprofil pontosítása
        </Button>
        <Button mode="text" onPress={onSearch} style={styles.secondary} contentStyle={styles.target44} testID="empty-search">
          Keresés újra
        </Button>
      </Surface>
    );
  }

  return (
    <Surface style={styles.surface} elevation={2} testID="empty-none">
      <Text variant="titleLarge" style={styles.title}>
        Most nincs a cégedhez illő nyitott pályázat
      </Text>
      {lastSearch && lastSearch.candidatesConsidered > 0 ? (
        <Text variant="bodyMedium" style={styles.looked} testID="empty-none-looked">
          {`${lookedText(lastSearch.candidatesConsidered)}.`}
        </Text>
      ) : null}
      <Text variant="bodyMedium" style={styles.body}>
        Lefuttattuk a keresést, de a jelenlegi kiírások közül egyik sem illik a cégprofilodhoz. Az automatikus keresés a
        Beállításokban megadott gyakorisággal újra lefut, és ha új, hozzád illő kiírás jön, itt látod.
      </Text>
      <Button mode="contained" onPress={onEditProfile} contentStyle={styles.target44} testID="empty-edit-profile">
        Cégprofil kiegészítése
      </Button>
      <Button mode="text" onPress={onSearch} style={styles.secondary} contentStyle={styles.target44} testID="empty-search">
        Keresés újra
      </Button>
    </Surface>
  );
}

const styles = StyleSheet.create({
  target44: {
    minHeight: 44,
  },
  surface: {
    padding: 24,
    borderRadius: 16,
    backgroundColor: tokens.surface,
    alignItems: 'center',
  },
  title: {
    textAlign: 'center',
    marginBottom: 12,
  },
  looked: {
    textAlign: 'center',
    marginBottom: 8,
    color: tokens.good,
    fontWeight: '600',
  },
  body: {
    textAlign: 'center',
    marginBottom: 24,
    color: tokens.ink3,
  },
  note: {
    textAlign: 'center',
    marginTop: 16,
    color: tokens.ink3,
  },
  secondary: {
    marginTop: 8,
  },
});
