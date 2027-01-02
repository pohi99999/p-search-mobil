import { readFileSync } from 'fs';
import { join } from 'path';
import type { BusinessProfile } from '../../types/database';
import type { MatchWithGrant } from '../../hooks/useHomeData';
import type { CallText } from '../eligibility';
import { conditionsUnread, excludedLast, grantEligibility, withExclusions } from '../matchExclusion';
import { sortMatches } from '../matchSort';
import { sortFreshFirst } from '../matchStatus';
import { withoutWeakMatches } from '../matchVisibility';

const CALLS: CallText[] = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'callTexts.json'), 'utf8'));
const NOW = new Date(2026, 11, 10, 10, 0, 0);
const link = (code: string) => `https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=${encodeURIComponent(code)}`;
const profile = (p: Partial<BusinessProfile>) => ({ id: 'b', company_name: 'Minta Kft.', employee_count: null, yearly_revenue: null, ...p }) as BusinessProfile;
const SMALL = profile({ yearly_revenue: 5_000_000, project_county: 'Vas' });

const match = (id: string, match_score: number, code?: string, grants: object = {}): MatchWithGrant =>
  ({
    id, match_score, status: 'new',
    grants: { title: id, deadline: null, amount_min: null, amount_max: 10_000_000, source_url: code ? link(code) : null, ...grants },
  }) as unknown as MatchWithGrant;

// 2.1.3 ahead of everything in every order; 5.1.0 as the search stores an excluded one.
const ROWS = [
  match('g213', 90, 'GINOP_PLUSZ-2.1.3-24', { amount_max: 90_000_000, deadline: '2026-12-12' }),
  match('a', 80),
  match('k510', 0, 'KEHOP_PLUSZ-5.1.0-26'),
  match('b', 60),
  match('weak', 40),
];
const list = (p: BusinessProfile, calls = CALLS) => sortFreshFirst(withoutWeakMatches(withExclusions(ROWS, calls, p, NOW), new Set()));
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe('the list', () => {
  it('a surely excluded grant is not first but last, with its reason, and is not hidden', () => {
    const rows = list(SMALL);
    expect(ids(rows)).toEqual(['a', 'b', 'g213', 'k510']);
    expect(rows.map((r) => r.exclusion_reason)).toEqual([
      // by name only: the numbers stand in the check on the details
      null, null, expect.stringMatching(/^Kizáró ok: éves árbevétel(, [^()\d]+)?$/), 'Kizáró ok: a megvalósítás helye',
    ]);
  });

  it('it stays last in every order the user can choose', () => {
    for (const sort of ['recommended', 'deadline', 'amount'] as const) {
      expect(ids(sortMatches(withExclusions(ROWS, CALLS, SMALL, NOW), sort, NOW)).slice(-2)).toEqual(['g213', 'k510']);
      expect(ids(sortMatches(withExclusions(ROWS, CALLS, profile({}), NOW), sort, NOW))[0]).toBe('g213');
    }
  });

  it("without an answer in the profile, or without the rules, the list is today's", () => {
    expect(ids(list(profile({})))).toEqual(['g213', 'a', 'b']);
    expect(ids(list(SMALL, []))).toEqual(['g213', 'a', 'b']);
  });

  it('among the earlier matches it is last too, still behind every fresh one', () => {
    const rows = withExclusions([{ ...ROWS[0], status: 'stale' }, { ...ROWS[1], status: 'stale' }, ROWS[2], ROWS[3]], CALLS, SMALL, NOW);
    expect(ids(sortFreshFirst(rows))).toEqual(['b', 'k510', 'a', 'g213']);
  });

  it('a membership call stays hidden even when excluded; a match without its grant is left alone', () => {
    const club = match('club', 80, 'GINOP_PLUSZ-2.1.3-24', { title: 'Klaszter tagság', amount_max: null });
    expect(withoutWeakMatches(withExclusions([club], CALLS, SMALL, NOW), new Set())).toEqual([]);
    expect(withExclusions([{ id: 'x', grants: null }], CALLS, SMALL, NOW)).toEqual([{ id: 'x', grants: null, exclusion_reason: null }]);
    expect(excludedLast([])).toEqual([]);
  });

  it('marks the calls we have not read, and none when no call could be read at all', () => {
    const marks = (calls: CallText[]) => withExclusions(ROWS, calls, SMALL, NOW).map((r) => [r.id, r.conditions_unread]);
    expect(Object.fromEntries(marks(CALLS))).toEqual({ g213: undefined, k510: undefined, a: true, b: true, weak: true });
    expect(marks([]).filter(([, unread]) => unread)).toEqual([]);
    expect(conditionsUnread(null, CALLS)).toBe(false);
    expect(conditionsUnread({ source_url: link('NINCS-1.1.1-26') }, CALLS)).toBe(true);
  });

  it('today is the day on the device: a New Year may have closed one more year', () => {
    const p = profile({ closed_years: 2, closed_years_on: '2026-12-10' });
    const reason = (now: Date) => withExclusions([match('g145', 70, 'GINOP_PLUSZ-1.4.5-25')], CALLS, p, now)[0].exclusion_reason;
    expect(reason(new Date(2026, 11, 31, 23, 59))).toMatch(/^Kizáró ok: [^()]+$/);
    expect(reason(new Date(2027, 0, 1, 0, 1))).toBeNull();
  });
});

describe('one grant', () => {
  it('gives the conditions, the sentence, the rest to look at, and the call', () => {
    const e = grantEligibility({ source_url: link('GINOP_PLUSZ-1.4.3-24') }, CALLS, profile({ project_county: 'Vas' }), NOW)!;
    expect(e.verdict).toBe('unknown');
    expect(e.text).toBe('Nem tudjuk, hiányzik: a cégméret; a vállalkozási forma');
    expect(e.conditions.map((c) => `${c.condition}:${c.answer}`)).toEqual([
      'headcount:no_condition', 'closed_years:no_condition', 'location:meets', 'size:unknown', 'legal_form:unknown', 'revenue:no_condition',
    ]);
    expect(e.checks).toHaveLength(4);
    expect(e.call.document_date).toBe('2026-10-14');
  });

  it('says nothing about a call we have not read', () => {
    expect(grantEligibility({ source_url: link('GINOP_PLUSZ-9.9.9-99') }, CALLS, SMALL, NOW)).toBeNull();
    expect(grantEligibility({}, CALLS, SMALL, NOW)).toBeNull();
  });
});
