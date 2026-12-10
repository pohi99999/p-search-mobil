import { readFileSync } from 'fs';
import { join } from 'path';
import {
  callChecks,
  callCodeOf,
  callTextOf,
  eligibilityText,
  eligibilityVerdict,
  evaluateEligibility,
  exclusionReason,
  type CallText,
  type EligibilityCondition,
  type EligibilityProfile,
} from '../eligibility';

// callTexts.json is what the migration puts in (supabase/tests/eligibility.pglite.mjs compares them). The cases were
// written from the calls' texts by one reader and checked by another, before this code existed.
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));
const CALLS: CallText[] = fixture('callTexts.json');
const { today: TODAY, cases, limits } = fixture('eligibilityCases.json') as {
  today: string;
  cases: { n: number; call: string; profile: EligibilityProfile; want: Partial<Record<EligibilityCondition, string>> }[];
  limits: { call: string; condition: EligibilityCondition; profile: EligibilityProfile; want: string }[];
};
const allOn = (call: CallText): CallText => ({ ...call, rules: call.rules.map((r) => ({ ...r, active: true })) });
const callOf = (code: string) => CALLS.find((c) => c.call_code === code)!;
const linkOf = (code: string) => `https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=${encodeURIComponent(code)}`;
const answerOf = (call: CallText, condition: EligibilityCondition, profile: EligibilityProfile, today = TODAY) =>
  evaluateEligibility(call, profile, today).find((r) => r.condition === condition);

const G145 = callOf('GINOP_PLUSZ-1.4.5-25');
const G143 = callOf('GINOP_PLUSZ-1.4.3-24');
const K416 = callOf('KEHOP_PLUSZ-4.1.6-25');
/** Fits 1.4.5 in every condition that is switched on. */
const FITS: EligibilityProfile = {
  avg_headcount: 5, closed_years: 3, closed_years_on: '2026-12-01', project_county: 'Vas', company_size: 'small', legal_form: 'company', yearly_revenue: 100000000,
};

describe('the checked cases', () => {
  it.each(cases.map((c) => [c.n, c.call, c] as const))('trial case %i: %s', (_n, code, c) => {
    const got = Object.fromEntries(evaluateEligibility(callOf(code), c.profile, TODAY).map((r) => [r.condition, r.answer]));
    expect(got).toMatchObject(c.want);
  });

  // The operating result and the equity wait for their verification: the same code answers them once they are switched on.
  it.each(limits.map((l) => [l.call, l.condition, JSON.stringify(l.profile), l] as const))('limit value: %s %s %s', (code, condition, _p, l) => {
    expect(answerOf(allOn(callOf(code)), condition, l.profile)?.answer).toBe(l.want);
  });

  // Read from the same texts, but not part of the cases above: medium companies, egyéni cég (228) and nonprofit companies.
  it.each([
    ['2025-1.1.1-BAY_VOUCHER', 'meets', 'fails', 'fails'],
    ['GINOP_PLUSZ-2.1.3-24', 'fails', 'fails', 'fails'],
    ['GINOP_PLUSZ-1.4.3-24', 'meets', 'meets', 'meets'],
    ['GINOP_PLUSZ-1.4.4-24', 'meets', 'meets', 'meets'],
    ['GINOP_PLUSZ-1.4.5-25', 'meets', 'meets', 'fails'],
    ['DIMOP_PLUSZ-1.2.3/A-24', 'meets', 'meets', 'fails'],
    ['DIMOP_PLUSZ-1.2.3/B-24', 'meets', 'fails', 'fails'],
    ['KEHOP_PLUSZ-4.1.6-25', 'meets', 'meets', 'meets'],
    ['KEHOP_PLUSZ-5.1.0-26', 'meets', 'meets', 'meets'],
  ])('%s: medium %s, egyéni cég %s, nonprofit %s', (code, medium, soleCompany, nonprofit) => {
    expect([
      answerOf(callOf(code), 'size', { company_size: 'medium' })?.answer,
      answerOf(callOf(code), 'legal_form', { legal_form: 'sole_company' })?.answer,
      answerOf(callOf(code), 'legal_form', { legal_form: 'nonprofit_company' })?.answer,
    ]).toEqual([medium, soleCompany, nonprofit]);
    // A form we have no word for is a question, not an exclusion.
    expect(answerOf(callOf(code), 'legal_form', { legal_form: 'other' })?.answer).toBe('unknown');
  });

  it('covers every call and every condition', () => {
    expect(cases).toHaveLength(36);
    expect(limits).toHaveLength(64);
    expect(new Set(cases.map((c) => c.call)).size).toBe(9);
    expect(new Set(limits.map((l) => l.condition)).size).toBe(8);
  });
});

describe('what a missing or doubtful value means', () => {
  it('an empty profile is never a reason against the company, in any call', () => {
    for (const call of CALLS) {
      const results = evaluateEligibility(allOn(call), {}, TODAY);
      expect(results.filter((r) => r.answer === 'fails' || r.answer === 'meets')).toEqual([]);
      expect(eligibilityVerdict(results)).toBe('unknown');
    }
  });

  it('the older headcount does not decide on the threshold; the average does, and 0 is a real value', () => {
    const answer = (p: EligibilityProfile) => answerOf(G145, 'headcount', p)?.answer;
    expect([4, 5, 6].map((n) => answer({ employee_count: n }))).toEqual(['fails', 'unknown', 'meets']);
    expect([0, 4.9, 5].map((n) => answer({ avg_headcount: n, employee_count: 50 }))).toEqual(['fails', 'fails', 'meets']);
    expect(answerOf(G145, 'headcount', { employee_count: 5 })).toMatchObject({ ownValue: '5 fő', missingField: 'avg_headcount' });
  });

  it('a New Year since the answer may have closed one more year, and only then', () => {
    const answer = (years: number, on: string | null, today = TODAY) => answerOf(G145, 'closed_years', { closed_years: years, closed_years_on: on }, today)?.answer;
    expect(answer(2, '2026-01-02')).toBe('fails');
    expect(answer(2, '2026-12-10', '2027-01-01')).toBe('unknown');
    expect(answer(1, '2026-12-10', '2027-01-01')).toBe('fails');
    expect(answer(1, '2026-12-10', '2028-01-01')).toBe('unknown');
    expect(answer(3, '2020-01-01')).toBe('meets');
    expect(answer(2, null)).toBe('fails');
  });

  it('the own revenue comes first, then the one from the statement, and 0 counts as given', () => {
    const answer = (p: EligibilityProfile) => answerOf(G145, 'revenue', p)?.answer;
    expect(answer({ yearly_revenue: null, net_revenue: 100000000 })).toBe('meets');
    expect(answer({ yearly_revenue: 0, net_revenue: 100000000 })).toBe('fails');
  });

  it('the operating result is never taken from another figure', () => {
    const profile = { ebitda: 900000000, yearly_revenue: 900000000, net_revenue: 900000000, equity: 900000000 } as EligibilityProfile;
    expect(answerOf(allOn(G145), 'operating_result', profile)?.answer).toBe('unknown');
    expect(answerOf(allOn(G145), 'operating_result', { operating_result: -1 })).toMatchObject({ answer: 'fails', ownValue: '-1 Ft' });
  });

  it('numbers that arrive as text are numbers, anything else is missing', () => {
    const row = (v: unknown) => answerOf(G145, 'headcount', { avg_headcount: v } as EligibilityProfile)?.answer;
    expect([row('5.00'), row('4.5'), row(''), row('sok')]).toEqual(['meets', 'fails', 'unknown', 'unknown']);
  });

  it('where the text leaves the value open, it says what would decide it, and no field is asked for', () => {
    expect(answerOf(K416, 'size', { company_size: 'large' })).toMatchObject({ answer: 'unknown', missing: 'hogy a cég víziközmű-szolgáltató-e', missingField: null, ownValue: 'nagyvállalat' });
  });
});

describe('switching a condition on', () => {
  const on = (call: CallText, condition: EligibilityCondition): CallText => ({ ...call, rules: call.rules.map((r) => (r.condition === condition ? { ...r, active: true } : r)) });

  it('a condition that waits for its verification is neither answered nor used', () => {
    expect(answerOf(G145, 'operating_result', { operating_result: -1 })).toBeUndefined();
    expect(eligibilityVerdict(evaluateEligibility(G145, { ...FITS, operating_result: -1 }, TODAY))).toBe('nothing_found');
    expect(eligibilityVerdict(evaluateEligibility(on(G145, 'operating_result'), { ...FITS, operating_result: -1 }, TODAY))).toBe('excluded');
  });

  it('its sentence leaves "Ezt még nézd meg" only then, the others stay in order', () => {
    const before = callChecks(G145);
    expect(before).toHaveLength(4);
    expect(before[0]).toMatch(/üzemi eredményének 15-szöröse/);
    expect(callChecks(on(G145, 'operating_result'))).toEqual(before.slice(1));
    expect(callChecks(on(G145, 'equity'))).toEqual(before);
    expect(callChecks({ ...G145, checks: [...G145.checks].reverse() })).toEqual(before);
    // A linked rule that found no such condition in the text answers nothing, so its sentence stays.
    expect(callChecks({ ...G145, checks: [{ position: 1, sentence: 'S', condition: 'headcount' }], rules: G143.rules })).toEqual(['S']);
    // All nine linked sentences go when both conditions are on.
    expect(CALLS.map((c) => callChecks(allOn(c)).length)).toEqual(CALLS.map(() => 3));
  });
});

describe('the answer in words', () => {
  const text = (call: CallText, p: EligibilityProfile) => eligibilityText(evaluateEligibility(call, p, TODAY)).replace(/\u00a0/g, ' ');

  it('has three forms', () => {
    expect(text(G145, FITS)).toBe('Ezekben a feltételekben nem találtunk kizáró okot');
    expect(text(G145, { ...FITS, avg_headcount: 2.5, yearly_revenue: 5000000, company_size: null })).toBe(
      'Kizáró ok: létszám (a kiírásban: legalább 5 fő, a profilodban: 2,5 fő); éves árbevétel (a kiírásban: legalább 100 000 000 Ft, a profilodban: 5 000 000 Ft)',
    );
    expect(text(G145, { ...FITS, avg_headcount: null, company_size: null })).toBe(
      'Nem tudjuk, hiányzik: az utolsó lezárt üzleti év átlagos statisztikai létszáma; a cégméret',
    );
  });

  it('never says that the company is eligible', () => {
    const said = cases.map((c) => text(callOf(c.call), c.profile)).concat(text(G145, FITS), ...CALLS.map((c) => callChecks(c)));
    expect(said.filter((s) => /jogosult|megfelelsz|pályázhatsz!|biztos/i.test(s))).toEqual([]);
  });

  it('a threshold we worked out says how, and every answer carries its sentence, page and link', () => {
    const revenue = answerOf(callOf('GINOP_PLUSZ-2.1.3-24'), 'revenue', {});
    expect(revenue?.derivedNote).toMatch(/30 M Ft.*70%/);
    for (const call of CALLS) {
      for (const r of evaluateEligibility(allOn(call), {}, TODAY)) {
        expect(r.quote.length).toBeGreaterThan(20);
        expect(r.page).toBeGreaterThan(0);
        expect(r.sourceUrl).toBe(call.document_url);
        expect(r.requirement === null).toBe(r.answer === 'no_condition');
      }
    }
  });
});

describe('from a grant to its call', () => {
  it('finds the call by the code in the official link', () => {
    for (const call of CALLS) expect(callTextOf({ source_url: linkOf(call.call_code) }, CALLS)).toBe(call);
    expect(callCodeOf(linkOf('DIMOP_PLUSZ-1.2.3/A-24'))).toBe('DIMOP_PLUSZ-1.2.3/A-24');
    for (const source_url of [null, undefined, 'https://example.com/?code=GINOP_PLUSZ-1.4.5-25', linkOf('GINOP_PLUSZ-1.4.5-26')]) {
      expect(callTextOf({ source_url }, CALLS)).toBeNull();
    }
  });

  it('gives a reason only for a sure exclusion in a call we have read', () => {
    const reason = (source_url: string | null, p: EligibilityProfile) => exclusionReason({ source_url }, CALLS, p, TODAY);
    expect(reason(linkOf(G143.call_code), { project_county: 'Budapest' })).toBe('Kizáró ok: a megvalósítás helye (a kiírásban: csak Budapesten kívül, a profilodban: Budapest)');
    expect(reason(linkOf(G143.call_code), { project_county: 'Vas' })).toBeNull();
    expect(reason(linkOf(G143.call_code), {})).toBeNull();
    expect(reason(null, { project_county: 'Budapest' })).toBeNull();
  });
});

it('the server has the same file', () => {
  const root = join(__dirname, '..', '..', '..');
  expect(readFileSync(join(root, 'supabase/functions/_shared/eligibility.ts'), 'utf8')).toBe(readFileSync(join(root, 'src/lib/eligibility.ts'), 'utf8'));
});
