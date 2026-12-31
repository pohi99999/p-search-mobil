import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { Button, Chip, IconButton, Text, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { chipStyles, MatchListControls } from '../components/home/MatchListControls';
import { MatchCard } from '../components/MatchCard';
import { RetryButton } from '../components/RetryButton';
import { useProfile } from '../context/ProfileContext';
import { useAllGrants } from '../hooks/useAllGrants';
import { withAwaiting } from '../lib/awaitingScore';
import { loadCallTexts, useCallTexts, useCallTextsFailed } from '../lib/callTexts';
import type { GrantKind } from '../lib/grantKind';
import { filterByDeadline, filterByText, relatedWords, type DeadlineFilter } from '../lib/grantSearch';
import { withExclusions } from '../lib/matchExclusion';
import { filterByKind, kindOptions, sortMatches, type MatchSort } from '../lib/matchSort';
import type { AllGrantsScreenProps } from '../types/navigation';
import { tokens } from '../config/tokens';

export const ALL_GRANTS_TITLE = 'Nyitott kiírások';
export const ALL_GRANTS_NONE = 'Erre a szűrésre nincs nyitott kiírás.';
/** Above the list while the company or the rules could not be read: a call that rules the company out looks like any other then. */
export const NOT_CHECKED = 'Most nem tudtuk ellenőrizni, melyik kiírás zárja ki a cégedet.';
export const OTHER_CALLS_TITLE = 'Egyéb kiírások';
export const OTHER_CALLS_NOTE = 'Ezek állami szerveknek szólnak, technikai hitelkeretek, vagy nem adnak pénzt.';
const DEADLINES: { days: DeadlineFilter | null; label: string }[] = [
  { days: null, label: 'Bármikor' },
  { days: 30, label: '30 napon belül' },
  { days: 90, label: '90 napon belül' },
];

/**
 * Round 12-24 (D2, owner decision 21713): every open call, searchable, the same on a free and a Pro account. It asks no
 * AI: a call has a percentage only where a search of the user already gave one. What Pro adds stays behind the details.
 * The calls a company can apply to come first, and the numbers count those; the others follow under a heading of their
 * own (card b560b412, owner decision 12-24). The search, the filters and the order work in both parts.
 */
export function AllGrantsScreen({ navigation }: AllGrantsScreenProps) {
  const insets = useSafeAreaInsets();
  const { profile, failed: profileFailed, refreshProfile } = useProfile();
  const calls = useCallTexts();
  const rulesFailed = useCallTextsFailed();
  const companyFailed = !profile && profileFailed;
  // Without a company there is nothing to check against, so failed rules say nothing to such an account.
  const notChecked = companyFailed || (!!profile && rulesFailed);
  const checkAgain = async () => {
    await Promise.all([companyFailed ? refreshProfile() : null, rulesFailed ? loadCallTexts() : null]);
  };
  const { grants, others, loading, failed, reload } = useAllGrants();
  const [query, setQuery] = useState('');
  const [within, setWithin] = useState<DeadlineFilter | null>(null);
  const [kind, setKind] = useState<GrantKind | null>(null);
  const [sort, setSort] = useState<MatchSort>('deadline');

  // As on the home list: the reason, not a percentage, on a call that surely rules the company out.
  const all = useMemo(() => {
    if (!grants) return [];
    return profile ? withAwaiting(withExclusions(grants, calls, profile), calls) : grants;
  }, [grants, calls, profile]);
  const forCompanies = useMemo(() => all.filter((m) => !others.has(m.grant_id)), [all, others]);
  const [shown, shownOthers] = useMemo(() => {
    const found = sortMatches(filterByKind(filterByDeadline(filterByText(all, query), within), kind), sort);
    return [found.filter((m) => !others.has(m.grant_id)), found.filter((m) => others.has(m.grant_id))];
  }, [all, others, query, within, kind, sort]);
  const related = relatedWords(query);
  const reset = () => {
    setQuery('');
    setWithin(null);
    setKind(null);
  };

  const controls = (
    <View style={styles.controls}>
      <TextInput
        mode="outlined"
        value={query}
        onChangeText={setQuery}
        placeholder="Keresés, például: napelem"
        accessibilityLabel="Keresés a nyitott kiírások között"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        left={<TextInput.Icon icon="magnify" accessible={false} focusable={false} aria-hidden />}
        right={query ? <TextInput.Icon icon="close" onPress={() => setQuery('')} accessibilityLabel="Keresés törlése" testID="all-grants-clear" /> : undefined}
        style={styles.input}
        testID="all-grants-search"
      />
      {related.length > 0 ? (
        <Text variant="bodyMedium" style={styles.related} testID="all-grants-related">
          {`A kiírások más szavakat is használnak, ezért ezekre is kerestünk: ${related.join(', ')}.`}
        </Text>
      ) : null}
      <View style={[chipStyles.row, styles.deadlines]} accessibilityRole="radiogroup" accessibilityLabel="Beadási határidő">
        {DEADLINES.map(({ days, label }) => (
          <Chip
            key={label}
            selected={within === days}
            showSelectedCheck={false}
            onPress={() => setWithin(days)}
            style={[chipStyles.chip, within === days && chipStyles.chipOn]}
            textStyle={within === days ? chipStyles.chipOnText : chipStyles.chipText}
            accessibilityRole="radio"
            accessibilityState={{ selected: within === days }}
            testID={`all-grants-within-${days ?? 'any'}`}
          >
            {label}
          </Chip>
        ))}
      </View>
      {notChecked ? (
        <View style={styles.notChecked} accessibilityLiveRegion="polite" testID="all-grants-not-checked">
          <Text variant="bodyMedium" style={styles.notCheckedText}>{NOT_CHECKED}</Text>
          <RetryButton onRetry={checkAgain} testID="all-grants-check-retry" />
        </View>
      ) : null}
      {/* The count is read out when a filter changes it. */}
      <View aria-live="polite" accessibilityLiveRegion="polite">
        <MatchListControls shown={shown.length} total={forCompanies.length} others={shownOthers.length} sort={sort} onSort={setSort} kinds={kindOptions(forCompanies)} kind={kind} onKind={setKind} />
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <IconButton
          icon="arrow-left"
          size={24}
          iconColor={tokens.ink}
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
          accessibilityLabel="Vissza"
          testID="all-grants-back"
          style={styles.back}
        />
        <Text role="heading" aria-level={1} variant="titleLarge" style={styles.title}>
          {ALL_GRANTS_TITLE}
        </Text>
      </View>
      {grants ? (
        <FlatList
          data={[...shown, ...shownOthers]}
          keyExtractor={(m) => m.id}
          renderItem={({ item, index }) => (
            <>
              {index === shown.length ? (
                <View style={styles.others} testID="all-grants-others">
                  <Text role="heading" aria-level={2} variant="titleMedium" style={styles.othersTitle}>{OTHER_CALLS_TITLE}</Text>
                  <Text variant="bodyMedium" style={styles.othersNote}>{OTHER_CALLS_NOTE}</Text>
                </View>
              ) : null}
              <MatchCard item={item} onPress={() => navigation.navigate('GrantDetail', { match: item })} />
            </>
          )}
          ListHeaderComponent={controls}
          ListEmptyComponent={
            <View style={styles.message} testID="all-grants-none">
              <Text variant="bodyLarge" style={styles.messageText}>{ALL_GRANTS_NONE}</Text>
              <Button mode="outlined" onPress={reset} textColor={tokens.ink} contentStyle={styles.target44} testID="all-grants-reset">
                Szűrők törlése
              </Button>
            </View>
          }
          keyboardShouldPersistTaps="handled"
          refreshing={loading}
          onRefresh={reload}
          contentContainerStyle={{ paddingBottom: 24 + insets.bottom }}
          testID="all-grants-list"
        />
      ) : failed && !loading ? (
        <View style={styles.message} accessibilityRole="alert" testID="all-grants-failed">
          <Text variant="bodyLarge" style={styles.messageText}>A kiírások most nem töltődtek be. Ellenőrizd az internetkapcsolatot, és próbáld újra.</Text>
          <Button mode="contained" onPress={reload} contentStyle={styles.target44} testID="all-grants-retry">Újra</Button>
        </View>
      ) : (
        <View style={styles.message}>
          <ActivityIndicator size="large" color={tokens.accentInk} accessibilityLabel="A kiírások betöltése" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: tokens.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4 },
  back: { width: 44, height: 44 },
  title: { flex: 1, color: tokens.heading },
  controls: { gap: 12, paddingTop: 4, paddingBottom: 4 },
  input: { marginHorizontal: 16, backgroundColor: tokens.surface },
  related: { marginHorizontal: 16, color: tokens.ink2 },
  deadlines: { marginHorizontal: 16 },
  notChecked: { marginHorizontal: 16, gap: 8, alignItems: 'flex-start' },
  notCheckedText: { color: tokens.ink },
  others: { marginHorizontal: 16, marginTop: 24, marginBottom: 8, gap: 4 },
  othersTitle: { color: tokens.heading },
  othersNote: { color: tokens.ink2 },
  message: { padding: 24, gap: 16, alignItems: 'center' },
  messageText: { textAlign: 'center', color: tokens.ink2 },
  target44: { minHeight: 44 },
});
