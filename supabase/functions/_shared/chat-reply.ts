// The chat's answer as the user gets it (Marveen 11443, 11446): when the question or the answer is about the conditions
// of the discussed call, the check's own sentence stands in front, whatever the model wrote.
import { answerLead, answerText, type GrantAnswer } from './eligibility-answer.ts';
import { aboutConditions, claimsEligibility, withoutClaims } from './eligibility-claims.ts';
import type { ChatTurn } from './input-limits.ts';
import { tablesToLines } from './table-lines.ts';

/** The check's words alone: when nothing usable is left of the model's. */
export const chatAnswerText = (a: GrantAnswer | null): string =>
  a ? answerText(a) : 'Azt, hogy a céged indulhat-e egy pályázaton, itt nem tudom megmondani. Nyisd meg a pályázatot a találataid közül, és onnan kérdezz rá a feltételekre.';

/** Instead of the whole sentence, when the conversation already has it and the result is the same. */
export function shortLead(a: GrantAnswer): string {
  if (a.verdict === 'excluded') return `A kizáró ok továbbra is fennáll: ${a.results.filter((r) => r.answer === 'fails').map((r) => r.label).join(', ')}.`;
  if (a.verdict === 'unknown') return 'Továbbra sem tudjuk, van-e kizáró ok, mert hiányzik hozzá adat.';
  if (a.verdict === null) return 'Ennek a kiírásnak a feltételeit nem ellenőriztük.';
  return 'Az ellenőrzött feltételekben továbbra sem találtunk kizáró okot.';
}

const RESULT = /^(?:Kizáró ok:|Nem tudjuk, hiányzik:|Ezekben a feltételekben nem találtunk kizáró okot|Ennek a kiírásnak a jogosultsági feltételeit nem ellenőriztük)/;
const plain = (s: string): string => s.replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();

/** The last result told in this conversation is the same one. */
function alreadyTold(lead: string, history: readonly ChatTurn[]): boolean {
  const last = history.findLast((t) => t.sender !== 'user' && RESULT.test(plain(t.text)));
  return last !== undefined && plain(last.text).startsWith(plain(lead));
}

const STATES_RESULT = /kizáró\s+ok|nem\s+tudjuk|nem\s+ellenőriz|hiányzik/iu;
const words = (s: string): string[] => (plain(s).toLowerCase().match(/[\p{L}\d]+/gu) ?? []).map((w) => (/\d/.test(w) ? w : w.slice(0, 5)));
/** The sentence tells the result again in nearly the same words: no figure that ours does not have, no advice after it. */
function nearCopy(sentence: string, ourText: string): boolean {
  if (!STATES_RESULT.test(plain(sentence))) return false;
  const ours = new Set(words(ourText));
  const its = words(sentence);
  if (its.some((w) => /\d/.test(w) && !ours.has(w))) return false;
  const long = its.filter((w) => w.length > 2);
  const own = long.filter((w) => !ours.has(w)).length;
  return own <= 3 && own <= long.length * 0.4;
}

/** The model was told not to repeat the result; when it did, ours stands and its opening sentence goes (two at most). */
function withoutResult(text: string, ours: string): string {
  let left = text;
  for (let i = 0; i < 2; i++) {
    const end = left.search(/[.!?][*_"”)]*(?:\n|\s+["„(*_]*\p{Lu}|$)/u);
    const first = end < 0 ? left : left.slice(0, end);
    if (!RESULT.test(plain(first)) && !nearCopy(first, ours)) break;
    left = end < 0 ? '' : left.slice(end).replace(/^[.!?*_"”)]+/, '').trim();
  }
  return left;
}

/** The answer as it goes out. The bubble shows plain lines and bold only, so a table becomes a list. */
export const chatReply = (reply: string, question: string, a: GrantAnswer | null, history: readonly ChatTurn[]): string =>
  tablesToLines(checkedReply(reply, question, a, history));

function checkedReply(reply: string, question: string, a: GrantAnswer | null, history: readonly ChatTurn[]): string {
  let text = reply;
  const claimed = claimsEligibility(reply, a);
  if (claimed) {
    const rest = withoutClaims(reply, a);
    if (!rest.usable) return chatAnswerText(a);
    text = rest.text;
  }
  if (a === null) return claimed ? `${chatAnswerText(null)}\n\n${text}` : text;
  if (!claimed && !aboutConditions(question, true) && !aboutConditions(reply)) return text;
  const lead = answerLead(a);
  return [alreadyTold(lead, history) ? shortLead(a) : lead, withoutResult(text, `${lead} ${shortLead(a)}`)].filter(Boolean).join('\n\n');
}
