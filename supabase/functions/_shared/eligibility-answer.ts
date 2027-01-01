// What the chat and the action plan say about the conditions of a call (Marveen 11376). Live on 12-10 the chat told a
// company that the call had no revenue threshold and that its headcount was fine, while the rules exclude it. The answer
// is the evaluator's (eligibility.ts, the same as in the list and the search): the model gets it, code writes it in front
// of the model's text (chat-reply.ts), and takes out what the model claims beyond it (eligibility-claims.ts).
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
import { SECTOR_CONDITION, sectorNotice, sectorOf } from './call-sector.ts';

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
  /** The sector the call is surely for; null: we do not know of one. Never compared with the company. */
  sector: string | null;
}

export function grantAnswer(
  grant: { source_url?: string | null; title?: string | null; description?: string | null },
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
    unchecked: [SECTOR_CONDITION, ...(Object.keys(CONDITION_LABELS) as EligibilityCondition[]).filter((c) => !ruled.has(c)).map((c) => CONDITION_LABELS[c])],
    checks: call ? callChecks(call) : [],
    documentDate: call?.document_date ?? null,
    sector: sectorOf(grant),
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

/** The result in one sentence, and under it how a figure of ours that rules the company out was counted. */
export function answerLead(a: GrantAnswer): string {
  if (a.verdict === null) {
    return `Ennek a kiírásnak a jogosultsági feltételeit nem ellenőriztük, ezért nem tudjuk, van-e kizáró ok. Nézd meg a felhívásban: ${a.unchecked.join(', ')}.`;
  }
  const notes = a.results.filter((r) => r.answer === 'fails' && r.derivedNote).map((r) => r.derivedNote);
  return [sentence(a), ...notes].join('\n');
}

/** The whole answer for the user, written by code: the first task of the plan, and the chat's last resort. */
export const answerText = (a: GrantAnswer): string =>
  a.checks.length > 0 && a.verdict !== null ? `${answerLead(a)}\nEzt még nézd meg: ${a.checks.join(' ')}` : answerLead(a);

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
    ...(a.sector ? [`- A kiírás ennek az ágazatnak szól: ${a.sector}. Azt, hogy a cég ide tartozik-e, nem ellenőriztük.`] : []),
    ...(a.unchecked.length > 0 ? [`- Ezeket a feltételeket nem ellenőriztük: ${a.unchecked.join(', ')}`] : []),
    ...(a.checks.length > 0 ? ['Ezt még nézd meg (a táblán kívüli feltételek):', ...a.checks.map((c) => `- ${c}`)] : []),
  ].join('\n');
}

/** For the chat, with or without a discussed grant. */
export const CHAT_ANSWER_RULE =
  `- Arról, hogy a cég indulhat-e egy pályázaton, csak a lenti JOGOSULTSÁGI ELLENŐRZÉS szerint beszélj, és annak soha ne mondj ellent, akkor sem, ha más adat vagy egy korábbi válaszod mást sugall (azt javítsd ki). Három válasz van: "Kizáró ok: ...", "Ezekben a feltételekben nem találtunk kizáró okot", "Nem tudjuk, hiányzik: ...". A "jogosult" és a "megfelelsz" szót ne írd le, és ne ígérd, hogy a cég indulhat.
- Ha a kérdés vagy a válaszod a feltételekről szól, az ellenőrzés eredményét az alkalmazás a válaszod elé írja: te ne ismételd meg, a részletekkel kezdd. Kizáró oknál ne a beadásra biztass. Ha a feltételekről kérdeznek, sorold fel az "Ezt még nézd meg" pontokat.
- Amelyik feltételt nem ellenőriztük, arról azt mondd, hogy nem ellenőriztük; ne azt, hogy nincs ilyen feltétel.
- Ha a felhasználó most ad meg új árbevételt vagy létszámot, az alkalmazás azzal számolja újra az ellenőrzést: te ne számold ki helyette, és a régi eredményt ne írd le. Más új cégadatot a cégprofiljában tud megadni.`;

/** For the plan: the app writes the answer into its first task, so the model writes the rest around it. */
export const PLAN_ANSWER_RULE =
  `A fenti ellenőrzésnek soha ne mondj ellent. Az eredményét az alkalmazás az első teendőben kiírja, ezért te ne írj arról, hogy a cég indulhat-e: a "jogosult" és a "megfelelsz" szót ne írd le. A jogosultsági feltételek és a felhívás átnézése ezzel megvan: olyan lépést ne írj, ami ugyanezt kéri, a következő teendővel kezdd. Ha kizáró ok van, a lépések ne a beadásról szóljanak, hanem arról, hogy a kizáró ok megváltozhat-e, és milyen más lehetőséget nézzen meg a cég.`;

/**
 * The first task of a plan. A sure reason comes first, then the sector, then the rest. A call we have not read and know
 * no sector of starts with the list of what to look up, and the sector is the first on it.
 */
export const answerTask = (a: GrantAnswer): { title: string; description: string } => ({
  title: a.verdict === 'excluded' ? 'Kizáró ok: ezt nézd meg először' : a.sector ? 'Nézd meg először, hogy a te ágazatodnak szól-e' : 'Nézd át a jogosultsági feltételeket',
  description: a.verdict === 'excluded' ? `${answerText(a)}\n${sectorNotice(a.sector)}` : a.verdict === null && !a.sector ? answerText(a) : `${sectorNotice(a.sector)}\n${answerText(a)}`,
});
