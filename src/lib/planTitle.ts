// The title the server gave a plan before the feature got its one name, "Akcióterv" (owner's decision, 2026-12-30):
// "<the grant's title> - Felkészülési Terv", or "Pályázati Felkészülési Terv" without a grant. Saved plans keep their
// title in the database; they are shown under the one name.
const OLD_ENDING = ' - Felkészülési Terv';
const OLD_ALONE = 'Pályázati Felkészülési Terv';
export const PLAN_TITLE_ENDING = ' - Akcióterv';
export const PLAN_TITLE_ALONE = 'Pályázati akcióterv';

/** A saved plan's title as the app shows it. Only the ending the server wrote is replaced; a grant's own title is kept. */
export function shownPlanTitle(title: string | null | undefined): string {
  const saved = (title ?? '').trim();
  if (saved === OLD_ALONE) return PLAN_TITLE_ALONE;
  if (saved.endsWith(OLD_ENDING)) return saved.slice(0, -OLD_ENDING.length) + PLAN_TITLE_ENDING;
  return saved;
}
