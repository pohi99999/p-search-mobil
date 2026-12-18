// grants.grant_type is free text from the ingest (2026-10-19: 63/63 filled, 7 spellings, e.g.
// "Vissza nem térítendő támogatás (VNT)", "Pénzügyi eszköz– hitel", "hitel",
// "Vissza nem térítendő és hitel hibrid"). The generators need the kind behind the spelling
// (card e388efe1, Péter 8603): a loan needs loan-application material, not grant-application text.

export type GrantKind = 'grant' | 'loan' | 'hybrid' | 'equity';

const GRANT = /vissza\s*nem\s*térítendő|\bvnt\b|támogatás/i;
const LOAN = /hitel|kölcsön/i;
const EQUITY = /kockázati\s*tőke|tőkebefektetés|tőkeprogram/i;

/**
 * The kind of a grant row. Both a non-refundable and a loan part make it hybrid. Empty or
 * unrecognised text falls back to 'grant', the material every document got before.
 */
export function grantKind(grantType: string | null | undefined): GrantKind {
  const t = (grantType ?? '').trim();
  const grant = GRANT.test(t), loan = LOAN.test(t);
  if (grant && loan) return 'hybrid';
  if (loan) return 'loan';
  if (EQUITY.test(t)) return 'equity';
  return 'grant';
}

/** What the money is called: venture capital is an investment, a loan is a loan (Péter's live test, 2026-12-11). */
export const fundingLabel = (kind: GrantKind): string =>
  ({ grant: 'Támogatás', loan: 'Hitel', hybrid: 'Támogatás és hitel', equity: 'Befektetés' })[kind];

/** For the chat, which may talk about several programmes at once. */
export const FUNDING_WORD_RULE =
  '- A pénzt a program típusa szerint nevezd: a kockázati tőke befektetés (a befektető tulajdonrészt kap), a hitel visszafizetendő hitel. Egyiket se nevezd támogatásnak; támogatás csak a vissza nem térítendő.';

export const FUNDING_REMINDER =
  'Az előző változatod támogatásnak nevezte ezt a programot, pedig nem az. Írd meg újra a típusának megfelelő szóval (befektetés, illetve hitel).';

/**
 * Right uses of the word beside an investment or a loan: saying what it is not ("nem (minősül) vissza nem térítendő
 * támogatás(nak)"), and the law's own terms: a subsidised loan IS de minimis aid (Ellenőr 11856).
 */
const RIGHTLY_SUPPORT = new RegExp([
  '(?<!\\p{L})nem\\s+(?:(?:egy|pedig|minősül|számít)\\s+)?(?:vissza\\s+nem\\s+térítendő\\s+)?támogatás\\p{L}*',
  '(?:csekély\\s+összegű|de\\s+minimis)\\s*(?:\\([^)]*\\)\\s*)?támogatás\\p{L}*',
  'állami\\s+támogatás(?:nak\\s+(?:minősül|számít)|i\\s+(?:szabály|jog|rend|kategóri|tartal)\\p{L}*)',
  'támogatás(?:tartal\\p{L}*|i\\s+(?:intenzitás|kategóri|tartal)\\p{L}*)',
].join('|'), 'giu');

/**
 * Does the text call a programme that is an investment or a loan "támogatás"? The programme's own title and type may
 * hold the word; a compound ("kamattámogatás") is another thing.
 */
export function callsItSupport(text: string, kind: GrantKind, names: readonly (string | null | undefined)[]): boolean {
  if (kind !== 'equity' && kind !== 'loan') return false;
  let own = text.replace(/\*\*|__/g, '');
  for (const n of names) if (n?.trim()) own = own.split(n.trim()).join(' ');
  return /(?<!\p{L})támogatás/iu.test(own.replace(RIGHTLY_SUPPORT, ' '));
}

/** One line for the action-plan prompt: what the next steps must cover for a loan, a hybrid or venture capital. */
export function actionPlanHint(kind: GrantKind): string {
  if (kind === 'loan') return 'A kiválasztott program visszafizetendő hitel, nem támogatás: a Következő Lépésekben a hitelkérelem előkészítése szerepeljen (pénzügyi beszámolók, a saját erő igazolása, a fedezet, a törlesztési terv), és ne nevezd támogatásnak.';
  if (kind === 'equity') return 'A kiválasztott program kockázatitőke-befektetés, nem támogatás és nem hitel: nevezd befektetésnek. A Következő Lépésekben a befektetői anyagok előkészítése szerepeljen (befektetői bemutató, tulajdonosi tábla, az átvilágítás előkészítése, cégértékelés).';
  if (kind === 'hybrid') return 'A kiválasztott program kombinált (vissza nem térítendő támogatás és hitel): a Következő Lépésekben a pályázati teendők mellett a hitelrész teendői is szerepeljenek (a saját erő igazolása, a fedezet, a törlesztési terv).';
  return '';
}
