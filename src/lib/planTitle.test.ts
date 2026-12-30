import fs from 'fs';
import path from 'path';
import { shownPlanTitle } from './planTitle';

// Owner's decision of 2026-12-30: the Pro feature has one name in the app, "Akcióterv". It also stood as
// "Felkészülési terv" (the comparison table, two sentences of the plan screen) and in the title the server gives a plan.
describe('shownPlanTitle', () => {
  it('a plan saved under the old name is shown under the one name; the saved title itself is not rewritten', () => {
    expect(shownPlanTitle('GINOP Plusz 2.1.3 - Felkészülési Terv')).toBe('GINOP Plusz 2.1.3 - Akcióterv');
    expect(shownPlanTitle('Pályázati Felkészülési Terv')).toBe('Pályázati akcióterv');
    expect(shownPlanTitle('  KKV Technológia Plusz Hitelprogram - Felkészülési Terv  ')).toBe('KKV Technológia Plusz Hitelprogram - Akcióterv');
  });

  it('only the ending the server wrote is changed: a grant whose own title holds the words keeps them', () => {
    expect(shownPlanTitle('Felkészülési Terv program - Felkészülési Terv')).toBe('Felkészülési Terv program - Akcióterv');
    expect(shownPlanTitle('A - Felkészülési Terv - B')).toBe('A - Felkészülési Terv - B');
    expect(shownPlanTitle('Vállalati Felkészülési Terv')).toBe('Vállalati Felkészülési Terv');
  });

  it('a title under the new name, and any other title, is shown as it is', () => {
    for (const title of ['GINOP Plusz 2.1.3 - Akcióterv', 'Pályázati akcióterv', 'Test Plan', 'Digitális akcióterv - GINOP-Plusz', '']) expect(shownPlanTitle(title)).toBe(title.trim());
  });

  it('a missing title gives an empty one', () => {
    expect(shownPlanTitle(null)).toBe('');
    expect(shownPlanTitle(undefined)).toBe('');
  });
});

describe('one name for the plan in the app', () => {
  // The words the user reads are in the sources: no file under src/ may name the plan the old way. Two places hold the
  // old words on purpose: the mapping above (it has to know what to replace), and the paywall's describing sentence,
  // which says what the plan is ("lépésenkénti felkészülési tervet ... készít") and is not its name.
  const ALLOWED: Record<string, RegExp> = {
    'lib/planTitle.ts': /Felkészülési Terv/g,
    'components/paywall/PaywallFeatures.tsx': /lépésenkénti felkészülési tervet és dokumentum-vázlatot készít/g,
  };
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'node_modules' ? [] : walk(full);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) ? [full] : [];
  });

  it('no source file says "felkészülési terv" or "Copilot akcióterv" outside the two places that must', () => {
    const src = path.join(__dirname, '..');
    const found: string[] = [];
    for (const file of walk(src)) {
      const rel = path.relative(src, file).split(path.sep).join('/');
      const text = fs.readFileSync(file, 'utf8').replace(ALLOWED[rel] ?? /$^/g, '');
      // "Copilot akcióterv" was a third wording of the same name, in the Pro gate's message
      text.split('\n').forEach((line, i) => { if (/felkészülési\s+(üzleti\s+)?terv|copilot\s+akcióterv/i.test(line)) found.push(`${rel}:${i + 1}`); });
    }
    expect(found).toEqual([]);
  });

  it('the two places still hold what they are allowed for (else the allowance is stale)', () => {
    const src = path.join(__dirname, '..');
    for (const [rel, allowed] of Object.entries(ALLOWED)) expect(fs.readFileSync(path.join(src, rel), 'utf8')).toMatch(new RegExp(allowed.source));
  });
});
