// What the chat and the action plan say about the conditions of a call (Marveen 11376). Live on 12-10 the chat told a
// company that the call had no revenue threshold and that its headcount was fine, while the rules exclude it. The answer
// is the evaluator's (eligibility.ts, the same as in the list and the search): the model gets it, and code checks that
// the model claims nothing beyond it.
import {
  callChecks,
  type CallText,
  callTextOf,
  CONDITION_LABELS,
  type ConditionResult,
  type EligibilityCondition,
  type EligibilityProfile,
  eligibilityText,
  type EligibilityVerdict,
  eligibilityVerdict,
  evaluateEligibility,
} from './eligibility.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

/** The calls we have read, with their rules; null when the read fails (a database older than 20261210180000 too). */
export async function loadCallTexts(supabase: SupabaseClient): Promise<CallText[] | null> {
  try {
    const { data, error } = await supabase
      .from('grant_call_texts')
      .select(
        'call_code, document_url, document_date, rules:grant_call_rules(condition, active, applies, min_value, accepted, refused, requirement, derived_note, undecided_note, quote, quote_page), checks:grant_call_checks(position, sentence, condition)',
      );
    if (!error && data) return data as CallText[];
    console.warn('A kiírások feltételei nem olvashatók:', error?.code);
  } catch (err) {
    console.warn('A kiírások feltételei nem olvashatók:', err instanceof Error ? err.name : 'hiba');
  }
  return null;
}

/** "YYYY-MM-DD" in Budapest. */
export const budapestDay = (now: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Budapest' }).format(now);

export interface GrantAnswer {
  /** null: we have not read this call. */
  verdict: EligibilityVerdict | null;
  results: ConditionResult[];
  /** The conditions without a rule, in words. */
  unchecked: string[];
  checks: string[];
  /** "YYYY-MM-DD" */
  documentDate: string | null;
}

export function grantAnswer(
  grant: { source_url?: string | null },
  calls: readonly CallText[] | null,
  profile: EligibilityProfile | null,
  now: Date = new Date(),
): GrantAnswer {
  const call = callTextOf(grant, calls ?? []);
  const results = call ? evaluateEligibility(call, profile ?? {}, budapestDay(now)) : [];
  const ruled = new Set(results.map((r) => r.condition));
  return {
    verdict: call && results.length > 0 ? eligibilityVerdict(results) : null,
    results,
    unchecked: (Object.keys(CONDITION_LABELS) as EligibilityCondition[]).filter((c) => !ruled.has(c)).map((c) => CONDITION_LABELS[c]),
    checks: call ? callChecks(call) : [],
    documentDate: call?.document_date ?? null,
  };
}

const source = (a: GrantAnswer): string => {
  const [y, m, d] = a.documentDate!.split('-');
  return `a felhívás ${y}. ${m}. ${d}-i szövege alapján`;
};

/** The answer in one sentence, with the date of the text it comes from. Only for a call we have read. */
const sentence = (a: GrantAnswer): string => `${eligibilityText(a.results)} (${source(a)}).`;

/** The line a generated document carries when the call surely rules the company out; null otherwise. */
export const documentNotice = (a: GrantAnswer): string | null => (a.verdict === 'excluded' ? `Figyelem! ${sentence(a)}` : null);

/** The answer for the user, written by code: the first task of the plan, and the chat's last resort. */
export function answerText(a: GrantAnswer): string {
  if (a.verdict === null) {
    return `Ennek a kiírásnak a jogosultsági feltételeit nem ellenőriztük, ezért nem tudjuk, van-e kizáró ok. Nézd meg a felhívásban: ${a.unchecked.join(', ')}.`;
  }
  const notes = a.results.filter((r) => r.answer === 'fails' && r.derivedNote).map((r) => r.derivedNote);
  const parts = [sentence(a), ...notes];
  if (a.checks.length > 0) parts.push(`Ezt még nézd meg: ${a.checks.join(' ')}`);
  return parts.join('\n');
}

const OUTCOME: Record<ConditionResult['answer'], (r: ConditionResult) => string> = {
  fails: () => 'KIZÁRÓ OK',
  meets: () => 'ebben nem találtunk kizáró okot',
  unknown: (r) => `nem tudjuk, hiányzik: ${r.missing}`,
  no_condition: () => 'a felhívás nem szab ilyen feltételt',
};

/** The evaluator's answer as the model gets it: every condition we looked at, and by name those we did not. */
export function answerPrompt(a: GrantAnswer): string {
  const lines = a.results.map((r) =>
    [
      `- ${r.label}: ${r.requirement ? `a kiírásban ${r.requirement}; ` : ''}${r.ownValue ? `a cégnél ${r.ownValue}; ` : ''}${OUTCOME[r.answer](r)}`,
      r.derivedNote && r.answer !== 'no_condition' ? ` (${r.derivedNote})` : '',
    ].join('')
  );
  return [
    `JOGOSULTSÁGI ELLENŐRZÉS${a.verdict === null ? '' : ` (${source(a)})`}, az alkalmazás számolta:`,
    `Eredmény: ${a.verdict === null ? 'ennek a kiírásnak a feltételeit nem ellenőriztük' : eligibilityText(a.results)}`,
    ...lines,
    ...(a.unchecked.length > 0 ? [`- Ezeket a feltételeket nem ellenőriztük: ${a.unchecked.join(', ')}`] : []),
    ...(a.checks.length > 0 ? ['Ezt még nézd meg (a táblán kívüli feltételek):', ...a.checks.map((c) => `- ${c}`)] : []),
  ].join('\n');
}

/** For the chat, with or without a discussed grant. */
export const CHAT_ANSWER_RULE =
  `- Arról, hogy a cég indulhat-e egy pályázaton, csak a lenti JOGOSULTSÁGI ELLENŐRZÉS szerint beszélj, és annak soha ne mondj ellent, akkor sem, ha más adat vagy egy korábbi válaszod mást sugall (azt javítsd ki). Három válasz van: "Kizáró ok: ...", "Ezekben a feltételekben nem találtunk kizáró okot", "Nem tudjuk, hiányzik: ...". A "jogosult" és a "megfelelsz" szót ne írd le, és ne ígérd, hogy a cég indulhat.
- Ha az ellenőrzés eredménye kizáró ok, és a kérdés a feltételekről vagy a beadásról szól, azzal kezdd a választ. Ha a feltételekről kérdeznek, add hozzá az "Ezt még nézd meg" pontokat és a felhívás dátumát.
- Amelyik feltételt nem ellenőriztük, arról azt mondd, hogy nem ellenőriztük; ne azt, hogy nincs ilyen feltétel.
- Ha a felhasználó most ad meg új cégadatot, az ellenőrzés a következő kérdésénél számol vele: ezt mondd meg, és ne számold ki helyette.`;

/** For the plan: the app writes the answer into its first task, so the model writes the rest around it. */
export const PLAN_ANSWER_RULE =
  `A fenti ellenőrzésnek soha ne mondj ellent. Az eredményét az alkalmazás az első teendőben kiírja, ezért te ne írj arról, hogy a cég indulhat-e: a "jogosult" és a "megfelelsz" szót ne írd le. Ha kizáró ok van, a lépések ne a beadásról szóljanak, hanem arról, hogy a kizáró ok megváltozhat-e, és milyen más lehetőséget nézzen meg a cég.`;

// "aláírásra jogosult", "cégjegyzésre jogosult" is about a person, and "jogosult-e" is a question.
const CLAIM =
  /(?<!\p{L})(?:(?<!(?:aláírásra|cégjegyzésre|képvisel\p{L}*)\s)jogosult(?:ak|nak|ként)?(?!\p{L}|-e)|megfelelsz(?!\p{L}|-e)|cég(?:ed|etek)?\s[^.!?\n]{0,60}megfelel(?!\p{L}|-e)|teljesíted\s[^.!?\n]{0,60}(?:feltétel|követelmény|küszöb))/iu;

/** The text says that the company may apply or meets a condition, which the app never does. */
export const claimsEligibility = (text: string): boolean => CLAIM.test(text);

export const CLAIM_REMINDER =
  'Az előző változatod azt állította, hogy a cég jogosult vagy megfelel egy feltételnek. Ilyet ne írj, és a jogosultsági ellenőrzés eredményének ne mondj ellent.';

/** The chat's answer when the model claims it twice. */
export const chatAnswerText = (a: GrantAnswer | null): string =>
  a ? answerText(a) : 'Azt, hogy a céged indulhat-e egy pályázaton, itt nem tudom megmondani. Nyisd meg a pályázatot a találataid közül, és onnan kérdezz rá a feltételekre.';

/** The first task of a plan. */
export const answerTask = (a: GrantAnswer): { title: string; description: string } => ({
  title: a.verdict === 'excluded' ? 'Kizáró ok: ezt nézd meg először' : 'Nézd át a jogosultsági feltételeket',
  description: answerText(a),
});
