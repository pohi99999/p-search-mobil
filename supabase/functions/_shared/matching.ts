/**
 * Grant matching engine.
 *
 * This module is the missing core of the product. Prior to it, `grant_matches`
 * was never written to by anything in the system (verified: 0 rows in
 * production), so every user's home screen stayed permanently empty no matter
 * how many grants were ingested.
 *
 * The same logic backs both entry points:
 *   - `match-grants`         — user-initiated ("Új AI Keresés")
 *   - `scheduled-grant-scan` — the recurring per-user agent (daily/weekly)
 *
 * Matching is a two-stage funnel:
 *   1. Cheap, deterministic retrieval — by words (grant-search.ts) or, until
 *      GRANT_SEARCH says so, a pgvector similarity search over `grant_chunks`;
 *      widened with recently published grants either way.
 *   2. A single batched model call (llm.ts) that scores the shortlisted grants
 *      against the company profile: one request instead of one per grant, since
 *      this runs for every user on a schedule.
 */

import { generateEmbedding, parseJsonFromModel } from './gemini.ts';
import { generateText } from './llm.ts';
import { formatAmountHu, formatDeadlineHu } from './grant-text.ts';
import { isSmeCandidate } from './candidate-filter.ts';
import { companyRevenue } from './company-context.ts';
import { companySearchWords, searchGrantIds } from './grant-search.ts';
import { type ExclusionCheck, loadEligibilityCheck, type ReadCheck } from './exclusion-check.ts';
import { withoutConditions } from './eligibility-claims.ts';
import { FUNDING_WORD_RULE, fundingLabel, grantKind } from './grant-kind.ts';
import { type GrantWindow, loadGrantWindows, withGrantWindow } from './grant-windows.ts';

/** Minimal shape of the Supabase client methods this module relies on. */
// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export interface BusinessProfileRow {
  id: string;
  company_name: string | null;
  industry_code: string | null;
  employee_count: number | null;
  yearly_revenue: number | null;
  net_revenue: number | null;
  ebitda: number | null;
  equity: number | null;
  goals: string | null;
}

export interface GrantRow {
  id: string;
  title: string;
  description: string | null;
  provider: string | null;
  grant_type: string | null;
  amount_min: number | null;
  amount_max: number | null;
  deadline: string | null;
  /** Set by withGrantWindow: the call cannot be submitted before this. */
  opens_at?: string | null;
  eligibility_criteria: string | null;
  source_url?: string | null;
}

export interface MatchResult {
  grant_id: string;
  match_score: number;
  match_reasoning: string;
}

export interface MatchRunSummary {
  candidates: number;
  scored: number;
  inserted: number;
  skippedLowScore: number;
  /** Found, but a condition of the call surely rules the company out: stored with the reason and 0 points. */
  excluded: number;
}

/**
 * Matches scoring below this are not worth showing to the user. P-Search round 6 (Péter 18328, Marveen 9167, live
 * 2026-11-25): 40 -> 50. Of 29 live matches 8 were below 50, no company is left with an empty list at 50 (nor at 55
 * or 60), and the little feedback there is does not argue for a stricter cut. src/lib/matchVisibility.ts keeps the
 * same value for matches already stored (a parity test pins the two).
 */
export const MIN_MATCH_SCORE = 50;

/** Upper bound on grants sent to the model in one scoring request. */
const MAX_CANDIDATES = 12;

/**
 * Card [C] (review 2026-10-25): the earliest deadline that still counts as open. A grant stays a candidate for its
 * whole deadline day in Budapest (the deadline is often stored as that day's midnight), the same cut the app uses.
 */
export function openGrantCutoffIso(now: Date = new Date(), timeZone = 'Europe/Budapest'): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(now).map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offsetMs = wall - Math.floor(now.getTime() / 1000) * 1000;
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day) - offsetMs).toISOString();
}

/**
 * Renders the company profile as the text that gets embedded and shown to the
 * scoring model. Missing fields are labelled rather than omitted so the model
 * can explicitly reason about gaps in the profile.
 */
export function buildProfileText(profile: BusinessProfileRow): string {
  const fmt = (n: number | null, suffix = ' Ft') =>
    n === null || n === undefined ? 'Nincs megadva' : `${n.toLocaleString('hu-HU')}${suffix}`;

  return [
    `Cégnév: ${profile.company_name ?? 'Nincs megadva'}`,
    `Főtevékenység (TEÁOR): ${profile.industry_code ?? 'Nincs megadva'}`,
    `Alkalmazottak száma: ${profile.employee_count ?? 'Nincs megadva'}`,
    `Éves árbevétel: ${fmt(companyRevenue(profile))}`,
    `EBITDA: ${fmt(profile.ebitda)}`,
    `Saját tőke: ${fmt(profile.equity)}`,
    `Fejlesztési célok: ${profile.goals ?? 'Nincs megadva'}`,
  ].join('\n');
}

/**
 * Collects grants worth scoring for this company.
 *
 * Semantic hits come first (ordered by similarity), then any other still-open
 * grant is appended as a fallback. The fallback matters on a young database:
 * with only a handful of grants ingested, a strict similarity threshold would
 * return nothing and the user would again see an empty screen.
 *
 * `rejected`: the grants the user marked "Nem releváns". They take no scoring place, so another grant moves up.
 * `exclusion`: why the company surely cannot apply (exclusion-check.ts). Such a grant met before the places are full
 * takes none either; it comes back in `excluded` with its reason, for the app's list (the versions before vc27 hide it).
 * `words`: look for these in the calls' own text, instead of the embedding; the profile text is then not embedded.
 * `windows`: the submission windows (grant-windows.ts); the model gets the closing that counts now, not the last one.
 */
export async function collectCandidateGrants(
  supabase: SupabaseClient,
  profileText: string,
  geminiApiKey: string,
  embed: (text: string, apiKey: string) => Promise<number[]> = generateEmbedding,
  rejected: ReadonlySet<string> = new Set(),
  exclusion: ExclusionCheck = () => null,
  windows: readonly GrantWindow[] = [],
  words: string[] | null = null,
): Promise<{ candidates: GrantRow[]; excluded: MatchResult[] }> {
  const nowIso = openGrantCutoffIso();
  const orderedIds: string[] = [];

  try {
    if (words) {
      orderedIds.push(...await searchGrantIds(supabase, words, nowIso, 40));
    } else {
      const embedding = await embed(profileText, geminiApiKey);
      const { data: chunks, error } = await supabase.rpc('match_grant_chunks', {
        query_embedding: embedding,
        match_threshold: 0.2,
        match_count: 40,
      });

      if (error) {
        console.warn('match_grant_chunks RPC hiba, folytatás fallback ággal:', error.message);
      } else if (Array.isArray(chunks)) {
        for (const chunk of chunks) {
          if (chunk?.grant_id && !orderedIds.includes(chunk.grant_id)) {
            orderedIds.push(chunk.grant_id);
          }
        }
      }
    }
  } catch (err) {
    // A failed search must not abort the run — the fallback path below can
    // still surface relevant grants using the deadline ordering alone.
    console.warn(`A ${words ? 'szó' : 'embedding'} alapú keresés sikertelen, fallback ág következik:`, err);
  }

  // Only grants that are still open are ever considered: not past their deadline, and not closed at the source
  // (source_closed_at, card [H2]). The semantic hits are fetched by id: reading them
  // only out of the newest 60 open grants dropped every older relevant one once there were more than 60
  // (review 2026-10-25, Irisz). The newest 60 stay as the fallback order behind them.
  const columns = 'id, title, description, provider, grant_type, amount_min, amount_max, deadline, eligibility_criteria, source_url';
  const openFilter = `deadline.is.null,deadline.gte.${nowIso}`;
  const [semantic, recent] = await Promise.all([
    orderedIds.length
      ? supabase.from('grants').select(columns).in('id', orderedIds).or(openFilter).is('source_closed_at', null)
      : Promise.resolve({ data: [] as GrantRow[], error: null }),
    supabase.from('grants').select(columns).or(openFilter).is('source_closed_at', null).order('created_at', { ascending: false }).limit(60),
  ]);

  const grantsError = semantic.error ?? recent.error;
  if (grantsError) {
    throw new Error(`Nem sikerült lekérdezni a pályázatokat: ${grantsError.message}`);
  }

  const byId = new Map<string, GrantRow>();
  for (const grant of [...(semantic.data ?? []), ...(recent.data ?? [])] as GrantRow[]) {
    byId.set(grant.id, grant);
  }

  // Semantic order first, then everything else that is still open.
  const ranked: GrantRow[] = [];
  for (const id of orderedIds) {
    const grant = byId.get(id);
    if (grant) {
      ranked.push(grant);
      byId.delete(id);
    }
  }
  for (const grant of byId.values()) {
    ranked.push(grant);
  }

  // P-Search kör 2 (Irisz P1-0): a call only public bodies may apply to, or a technical / HVSZ / intermediaries'
  // cost frame, never takes one of the scoring places; the filter runs before the cut, so an SME grant moves up.
  const candidates: GrantRow[] = [];
  const excluded: MatchResult[] = [];
  for (const grant of ranked) {
    if (candidates.length === MAX_CANDIDATES) break;
    if (rejected.has(grant.id) || !isSmeCandidate(grant)) continue;
    const reason = exclusion(grant);
    if (reason === null) candidates.push(withGrantWindow(grant, windows));
    else excluded.push({ grant_id: grant.id, match_score: 0, match_reasoning: reason });
  }
  return { candidates, excluded };
}

/**
 * The grants this company's user marked "Nem releváns" (grant_matches.feedback). Until 2026-12-10 no search read the
 * answer: a rejected grant was scored again every time, on one of the 12 places (measured on a live profile: 3 of 4
 * matches had been rejected before). Taking the answer back brings the grant into the next search. A failed read must
 * not stop the search: then nothing is left out.
 */
export async function rejectedGrantIds(supabase: SupabaseClient, businessProfileId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('grant_matches')
    .select('grant_id')
    .eq('business_id', businessProfileId)
    .eq('feedback', 'not_relevant');
  if (error) {
    console.warn('Az elutasított találatok nem olvashatók, a keresés nélkülük megy tovább:', error.code);
    return new Set();
  }
  return new Set(((data ?? []) as { grant_id: string }[]).map((r) => r.grant_id));
}

/**
 * The excluded grants to store: not the ones the user has already applied for, whose score and reasoning stay as they
 * were (Marveen 11419). When the statuses cannot be read none is stored: the next search can still add a reason, an
 * overwritten score would be lost.
 */
async function withoutApplied(supabase: SupabaseClient, businessProfileId: string, excluded: MatchResult[]): Promise<MatchResult[]> {
  if (excluded.length === 0) return excluded;
  const { data, error } = await supabase
    .from('grant_matches')
    .select('grant_id')
    .eq('business_id', businessProfileId)
    .eq('status', 'applied')
    .in('grant_id', excluded.map((m) => m.grant_id));
  if (error) {
    console.warn('A már beadott pályázatok nem olvashatók, a kizáró okok most nem kerülnek mentésre:', error.code);
    return [];
  }
  const applied = new Set(((data ?? []) as { grant_id: string }[]).map((r) => r.grant_id));
  return excluded.filter((m) => !applied.has(m.grant_id));
}

/** The mark of a call whose conditions the quick check answers; the rules of the prompt name it. */
const CHECKED_MARK = 'Ennél a feltételeket külön ellenőrizzük.';
/** When the model wrote about nothing but the conditions of such a call. */
export const REASON_WITHOUT_CONDITIONS = 'A kereső a céljaid és a tevékenységed alapján sorolta ide ezt a kiírást. A feltételeket a Gyors ellenőrzés mutatja.';

/**
 * Scores the shortlisted grants against the profile in one model call.
 *
 * `read`: the app's quick check answers the conditions of that call, from more of the company's data than the model gets
 * here (closed years, average headcount...). Its reason is then about the goals only, and code takes out what the model
 * still says about a condition (card addebf0b).
 */
export async function scoreCandidates(
  profileText: string,
  candidates: GrantRow[],
  read: ReadCheck = () => false,
): Promise<MatchResult[]> {
  if (candidates.length === 0) return [];

  const grantList = candidates
    .map((g, i) =>
      [
        `--- PÁLYÁZAT ${i + 1} ---`,
        `id: ${g.id}`,
        `Cím: ${g.title}`,
        `Kiíró: ${g.provider ?? 'Nincs megadva'}`,
        `Típus: ${g.grant_type ?? 'Nincs megadva'}`,
        // Copilot card: the app's amount and deadline rules, not the raw values (grant-text.ts).
        `${fundingLabel(grantKind(g.grant_type))} összege: ${formatAmountHu(g.amount_min, g.amount_max) ?? 'Nincs megadva'}`,
        `Határidő: ${formatDeadlineHu(g.deadline) ?? 'Nincs megadva'}`,
        ...(g.opens_at ? [`Még nem adható be, a benyújtás kezdete: ${formatDeadlineHu(g.opens_at)}`] : []),
        `Jogosultsági feltételek: ${g.eligibility_criteria ?? 'Nincs megadva'}`,
        ...(read(g) ? [CHECKED_MARK] : []),
        `Leírás: ${(g.description ?? 'Nincs megadva').slice(0, 1200)}`,
      ].join('\n'),
    )
    .join('\n\n');

  const prompt = `Magyar KKV-kra szakosodott pályázati szakértő vagy. Feladatod eldönteni, hogy az alábbi cég mennyire esélyes az egyes pályázatokon.

=== CÉGPROFIL ===
${profileText}

=== ELÉRHETŐ PÁLYÁZATOK ===
${grantList}

Értékeld MINDEGYIK pályázatot a cég szempontjából. Az értékelésnél vedd figyelembe:
- a cég méretét (alkalmazotti létszám, árbevétel) a jogosultsági feltételekhez képest,
- a főtevékenységet (TEÁOR) és a pályázat célcsoportját,
- a cég megadott fejlesztési céljait,
- a pénzügyi mutatókat (saját tőke, EBITDA), ha relevánsak.

Pontozás (match_score, 0-100 egész szám):
- 80-100: a cég egyértelműen jogosult és a pályázat illeszkedik a céljaihoz
- 60-79: valószínűleg jogosult, jó illeszkedés
- 40-59: bizonytalan jogosultság vagy részleges illeszkedés
- 0-39: nem jogosult vagy nem releváns

FONTOS szabályok:
- Csak a fent felsorolt pályázatokat értékeld, ne találj ki újakat.
- Az "id" mezőt pontosan másold vissza a fenti listából.
- A "match_reasoning" 1-2 tömör magyar mondat legyen, ami konkrétan a cég adataira hivatkozik.
- Ahol a pályázatnál ez áll: "${CHECKED_MARK}", ott a "match_reasoning" csak arról szóljon, mi illik a cég céljaihoz és tevékenységéhez. Létszámról, árbevételről, saját tőkéről, üzemi eredményről, lezárt üzleti évekről, cégméretről és cégformáról ott ne írj, és arról se, hogy valami hiányzik vagy ellenőrizni kell.
- A többi pályázatnál: ha a cégprofilban egy fontos adatnál "Nincs megadva" áll, azt írd le kockázatként, ne feltételezz. Olyan adatról, amely a cégprofilban nem szerepel (például a lezárt üzleti évek száma), ne írd, hogy hiányzik vagy nincs igazolva: itt a cég adatainak csak egy része látszik.
${FUNDING_WORD_RULE}
- A "match_reasoning" szövegében ne állítsd, hogy a cég jogosult vagy biztosan pályázhat, és a "jogosult" szót se használd: azt írd le, mi illik össze, és mit kell még ellenőrizni.

Válaszolj KIZÁRÓLAG egy JSON tömbbel, más szöveg nélkül, ebben a formában:
[{"grant_id":"<id>","match_score":<0-100>,"match_reasoning":"<magyar indoklás>"}]`;

  const raw = await generateText(prompt, { responseMimeType: 'application/json' });

  const parsed = parseJsonFromModel<MatchResult[]>(raw);
  if (!Array.isArray(parsed)) {
    throw new Error('A modell nem tömböt adott vissza a pontozásnál.');
  }

  const byId = new Map(candidates.map((c) => [c.id, c]));

  // The model occasionally echoes an index or a hallucinated id; anything that
  // is not one of the ids we sent is dropped rather than written to the DB.
  return parsed
    .filter((m) => m && byId.has(m.grant_id))
    .map((m) => ({
      grant_id: m.grant_id,
      match_score: Math.max(0, Math.min(100, Math.round(Number(m.match_score) || 0))),
      match_reasoning: reasonOf(m.match_reasoning, read(byId.get(m.grant_id)!)),
    }));
}

function reasonOf(given: unknown, read: boolean): string {
  const text = typeof given === 'string' ? given.trim() : '';
  if (read) return withoutConditions(text) || REASON_WITHOUT_CONDITIONS;
  return text || 'Nincs részletes indoklás.';
}

/**
 * Runs the full matching pipeline for one company and persists the results.
 *
 * Requires a service-role client: it writes `grant_matches` rows on behalf of
 * the user, including during unattended scheduled runs where no user JWT
 * exists. Callers are responsible for having authorised the business profile.
 */
export async function runMatchingForProfile(
  supabase: SupabaseClient,
  businessProfileId: string,
  geminiApiKey: string,
  byWords = false,
): Promise<MatchRunSummary> {
  const { data: profile, error: profileError } = await supabase
    .from('business_profiles')
    .select(
      'id, company_name, industry_code, employee_count, yearly_revenue, net_revenue, ebitda, equity, goals',
    )
    .eq('id', businessProfileId)
    .single();

  if (profileError || !profile) {
    throw new Error(`Cégprofil nem található: ${businessProfileId}`);
  }

  const profileText = buildProfileText(profile as BusinessProfileRow);
  const rejected = await rejectedGrantIds(supabase, businessProfileId);
  const { exclusion, read } = await loadEligibilityCheck(supabase, businessProfileId);
  const windows = await loadGrantWindows(supabase);
  const found = await collectCandidateGrants(supabase, profileText, geminiApiKey, undefined, rejected, exclusion, windows, byWords ? companySearchWords(profile.goals) : null);
  const candidates = found.candidates;
  const excluded = await withoutApplied(supabase, businessProfileId, found.excluded);

  if (candidates.length === 0 && excluded.length === 0) {
    return { candidates: 0, scored: 0, inserted: 0, skippedLowScore: 0, excluded: 0 };
  }

  const scored = await scoreCandidates(profileText, candidates, read);
  const worthShowing = scored.filter((m) => m.match_score >= MIN_MATCH_SCORE);

  // 0 points keep an excluded grant out of the older apps' list and the weekly e-mail (both hide weak matches).
  const toStore = [...worthShowing, ...excluded];

  if (toStore.length > 0) {
    // Upsert on (business_id, grant_id): a re-scan refreshes the score of an
    // existing match instead of creating a duplicate card on the home screen.
    // `status` is deliberately not written so a user's own 'ignored'/'applied'
    // decision survives future scans.
    const { error: upsertError } = await supabase.from('grant_matches').upsert(
      toStore.map((m) => ({
        business_id: businessProfileId,
        grant_id: m.grant_id,
        match_score: m.match_score,
        match_reasoning: m.match_reasoning,
      })),
      { onConflict: 'business_id,grant_id', ignoreDuplicates: false },
    );

    if (upsertError) {
      throw new Error(`Nem sikerült menteni az egyezéseket: ${upsertError.message}`);
    }
  }

  // Card 2428c38f: a new scan re-scores only the grants it found; the business's older 'new'
  // matches kept their reasoning from the old profile and sat in the list mixed with the fresh ones.
  // They are marked 'stale' (not deleted: an action plan may hang on them), and a stale match the
  // new scan found again goes back to 'new'. A user's own 'ignored'/'applied' rows are not touched.
  await markStaleMatches(supabase, businessProfileId, toStore.map((m) => m.grant_id));

  return {
    candidates: candidates.length,
    scored: scored.length,
    inserted: worthShowing.length,
    skippedLowScore: scored.length - worthShowing.length,
    excluded: excluded.length,
  };
}

/**
 * Computes the next due timestamp for a given cadence.
 * Returns null for 'manual', which removes the user from the scheduler.
 */
export function computeNextScanAt(frequency: string, from: Date = new Date()): string | null {
  if (frequency === 'daily') {
    return new Date(from.getTime() + 24 * 60 * 60 * 1000).toISOString();
  }
  if (frequency === 'weekly') {
    return new Date(from.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  return null;
}

export const STALE_MATCH_STATUS = 'stale';

/** After a scan: 'new' matches of the business outside `freshGrantIds` become 'stale'; 'stale' ones inside go back to 'new'. */
export async function markStaleMatches(
  supabase: SupabaseClient,
  businessProfileId: string,
  freshGrantIds: string[],
): Promise<{ staled: number; revived: number }> {
  const idList = `(${freshGrantIds.map((id) => `"${id}"`).join(',')})`;
  let staleQuery = supabase
    .from('grant_matches')
    .update({ status: STALE_MATCH_STATUS })
    .eq('business_id', businessProfileId)
    .eq('status', 'new');
  if (freshGrantIds.length > 0) staleQuery = staleQuery.not('grant_id', 'in', idList);
  const { data: staled, error: staleError } = await staleQuery.select('id');
  if (staleError) throw new Error(`Nem sikerült a régi egyezéseket megjelölni: ${staleError.message}`);
  let revived: { id: string }[] | null = [];
  if (freshGrantIds.length > 0) {
    const { data, error: reviveError } = await supabase
      .from('grant_matches')
      .update({ status: 'new' })
      .eq('business_id', businessProfileId)
      .eq('status', STALE_MATCH_STATUS)
      .in('grant_id', freshGrantIds)
      .select('id');
    if (reviveError) throw new Error(`Nem sikerült a régi egyezéseket frissíteni: ${reviveError.message}`);
    revived = data;
  }
  return { staled: staled?.length ?? 0, revived: revived?.length ?? 0 };
}
