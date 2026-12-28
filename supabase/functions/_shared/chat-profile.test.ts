import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { chatProfileDecision, chatProfileId, MAX_EMPLOYEES, MAX_FORINT_DIGITS, modelProfileNumbers } from './chat-profile.ts';

// Lumen's live chat 4937: business_profile_id null, match id given, the account had a profile.
Deno.test('a missing profile id is taken from the discussed match', () => {
  assertEquals(chatProfileId(null, 'bp-1'), { id: 'bp-1', source: 'match' });
  assertEquals(chatProfileId(undefined, 'bp-1'), { id: 'bp-1', source: 'match' });
  assertEquals(chatProfileId('', 'bp-1'), { id: 'bp-1', source: 'match' });
});

Deno.test('the id the client sent wins; nothing at all gives null', () => {
  assertEquals(chatProfileId('bp-own', 'bp-1'), { id: 'bp-own', source: 'request' });
  assertEquals(chatProfileId(null, null), null);
  assertEquals(chatProfileId(null, undefined), null);
});

Deno.test('ownership: own profile is used; a foreign sent id is refused, a foreign match profile skipped', () => {
  assertEquals(chatProfileDecision('request', 'u1', 'u1'), 'use');
  assertEquals(chatProfileDecision('match', 'u1', 'u1'), 'use');
  assertEquals(chatProfileDecision('request', 'u2', 'u1'), 'forbidden');
  assertEquals(chatProfileDecision('match', 'u2', 'u1'), 'skip');
  assertEquals(chatProfileDecision('request', null, 'u1'), 'skip');
});

// Review of PR #437, note 3: the model's figures went into the profile as they came, past the limits of the app's forms.
const TOP = 10 ** MAX_FORINT_DIGITS - 1;

Deno.test('a whole figure within the limits is kept, under the column it belongs to', () => {
  assertEquals(modelProfileNumbers({ revenue: 90_000_000 }), { kept: { yearly_revenue: 90_000_000 }, refused: [] });
  assertEquals(modelProfileNumbers({ employee_count: 12 }), { kept: { employee_count: 12 }, refused: [] });
  assertEquals(modelProfileNumbers({ revenue: 0, employee_count: 0 }), { kept: { yearly_revenue: 0, employee_count: 0 }, refused: [] });
  assertEquals(modelProfileNumbers({ revenue: TOP, employee_count: MAX_EMPLOYEES }), { kept: { yearly_revenue: TOP, employee_count: MAX_EMPLOYEES }, refused: [] });
  assertEquals([MAX_EMPLOYEES, TOP], [1_000_000, 999_999_999_999_999]);
});

Deno.test('a figure that is negative, not whole or over its limit is left out, the other one is kept', () => {
  for (const bad of [-1, -5_000_000, 1.5, 0.5, TOP + 1, 1e20, NaN, Infinity, -Infinity]) {
    assertEquals(modelProfileNumbers({ revenue: bad, employee_count: 3 }), { kept: { employee_count: 3 }, refused: ['revenue'] }, String(bad));
  }
  for (const bad of [-1, 1.5, MAX_EMPLOYEES + 1, 2_147_483_648, 1e20, NaN, Infinity]) {
    assertEquals(modelProfileNumbers({ revenue: 7, employee_count: bad }), { kept: { yearly_revenue: 7 }, refused: ['employee_count'] }, String(bad));
  }
  assertEquals(modelProfileNumbers({ revenue: -1, employee_count: 1.5 }), { kept: {}, refused: ['revenue', 'employee_count'] });
});

Deno.test('what is not a number is no figure: nothing kept, nothing refused', () => {
  for (const given of [null, undefined, 'revenue', 5, [], [1, 2], {}, { revenue: '90000000' }, { revenue: null, employee_count: undefined }, { employee_count: true }, { yearly_revenue: 5 }]) {
    assertEquals(modelProfileNumbers(given), { kept: {}, refused: [] }, JSON.stringify(given));
  }
});

