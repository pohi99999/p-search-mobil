// P-Search round 12-31 (Stratéga 1, Marveen 15429): the call as a text for the accountant or the grant writer. Public data
// of the call only: nothing of the company, no score and no reasoning, as the text leaves the user's hands.
import { Platform, Share } from 'react-native';
import type { Grant } from '../types/database';
import { formatGrantAmount } from './grantAmount';
import { grantKindLabel, LOAN_NOTE } from './grantKind';
import { grantDeadline, reopensLine } from './grantSchedule';

/** The accountant gets no screen with a label, and a title need not say that money is paid back: a loan's note, or the page's label. */
function paidBackLine(grantType: string | null | undefined): string | null {
  const info = grantKindLabel(grantType);
  if (info?.kind === 'loan') return LOAN_NOTE;
  return info?.kind === 'mixed' || info?.kind === 'repayable' ? info.detail : null;
}

/** Days as dates, never "még 33 nap": the text is read later than it is sent. */
export function grantShareText(grant: Grant, sourceUrl: string | null, now: Date = new Date()): string {
  const deadline = grantDeadline(grant, now);
  const amount = formatGrantAmount(grant.amount_min, grant.amount_max);
  return [
    grant.title.trim(),
    deadline.opens ? `Beadás kezdete: ${deadline.opens.date}` : null,
    deadline.tone === 'unknown' ? 'A kiírás nem ad meg határidőt.' : deadline.tone === 'expired' ? deadline.label : `Beadási határidő: ${deadline.date}`,
    reopensLine(grant, now),
    // "keretösszeg 138 937 500 000 Ft" is the whole programme's budget and names itself.
    amount ? (amount.startsWith('keretösszeg') ? `K${amount.slice(1)}` : `Összeg: ${amount}`) : null,
    paidBackLine(grant.grant_type),
    sourceUrl ? `Hivatalos kiírás: ${sourceUrl}` : null,
    'A hivatalos kiírás a mérvadó.',
  ].filter(Boolean).join('\n');
}

/** A phone always has a share sheet; a browser may not (Firefox on a computer): there the text is copied. */
export const canShare = (): boolean => Platform.OS !== 'web' || typeof globalThis.navigator?.share === 'function';

/** What happened, for the button: 'closed' is the user changing their mind, and needs no word. */
export type ShareOutcome = 'shared' | 'copied' | 'closed' | 'failed';

export async function shareText(text: string): Promise<ShareOutcome> {
  try {
    if (!canShare()) {
      await globalThis.navigator.clipboard.writeText(text);
      return 'copied';
    }
    const result = await Share.share({ message: text });
    return result?.action === Share.dismissedAction ? 'closed' : 'shared';
  } catch (err) {
    return (err as { name?: string } | null)?.name === 'AbortError' ? 'closed' : 'failed';
  }
}
