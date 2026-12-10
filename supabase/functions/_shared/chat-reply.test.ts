// Marveen 11443, 11446: the check's own sentence in front of the chat's answer, whole once, then a short one.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { CallText, EligibilityProfile } from './eligibility.ts';
import { answerLead, answerText, grantAnswer } from './eligibility-answer.ts';
import { chatAnswerText, chatReply, shortLead } from './chat-reply.ts';
import { claimsEligibility } from './eligibility-claims.ts';

const CALLS = JSON.parse(await Deno.readTextFile(new URL('../../../src/lib/__tests__/fixtures/callTexts.json', import.meta.url))) as CallText[];
const NOW = new Date('2026-12-10T12:00:00Z');
const answer = (profile: EligibilityProfile, code = 'GINOP_PLUSZ-2.1.3-24') =>
  grantAnswer({ source_url: `https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=${code}` }, CALLS, profile, NOW);
const FULL: EligibilityProfile = { yearly_revenue: 90_000_000, avg_headcount: 4, closed_years: 3, closed_years_on: '2026-12-01', project_county: 'Vas', company_size: 'small', legal_form: 'company' };
const EXCLUDED = answer({ yearly_revenue: 5_000_000 });
const ALL = {
  excluded: EXCLUDED,
  unknown: answer({}),
  clear: answer(FULL),
  unread: answer(FULL, 'GINOP_PLUSZ-9.9.9-26'),
};
const turn = (text: string, sender = 'ai') => ({ id: 'x', sender, text });
const ASK = 'Elég az árbevételem?';
const REST = 'A felhívás szövegét érdemes elejétől a végéig elolvasnod, mert a mellékletek listája is abban van.';

Deno.test('every result stands in front of an answer about the conditions, whatever the model wrote', () => {
  for (const [name, a] of Object.entries(ALL)) {
    assertEquals(chatReply(REST, ASK, a, []), `${answerLead(a)}\n\n${REST}`, name);
    assertEquals(chatReply('A létszám az átlagos statisztikai létszám.', 'És nálam?', a, []).startsWith(answerLead(a)), true, name);
    assertEquals(chatReply(REST, 'Mikor zárul?', a, []), REST, `${name}: not about the conditions`);
  }
  assertEquals(chatReply(REST, ASK, null, []), REST, 'no call is discussed');
});

Deno.test('whole once in a conversation, short while the result is the same', () => {
  const words = {
    excluded: 'A kizáró ok továbbra is fennáll: éves árbevétel.',
    unknown: 'Továbbra sem tudjuk, van-e kizáró ok, mert hiányzik hozzá adat.',
    clear: 'Az ellenőrzött feltételekben továbbra sem találtunk kizáró okot.',
    unread: 'Ennek a kiírásnak a feltételeit nem ellenőriztük.',
  };
  for (const [name, a] of Object.entries(ALL)) {
    const short = words[name as keyof typeof words];
    assertEquals(shortLead(a), short);
    assert(!claimsEligibility(short, a), short);
    const first = chatReply(REST, ASK, a, []);
    const second = chatReply(REST, ASK, a, [turn(ASK, 'user'), turn(first)]);
    assertEquals(second, `${short}\n\n${REST}`);
    assertEquals(chatReply(REST, ASK, a, [turn(first), turn(second)]), `${short}\n\n${REST}`, 'the third one too');
    assertEquals(chatReply(REST, ASK, a, [turn(first, 'user')]), first, 'the user quoting it is not us telling it');
  }
});

Deno.test('a changed result is told whole, also when it changes back', () => {
  const a = chatReply(REST, ASK, ALL.excluded, []);
  const b = chatReply(REST, ASK, ALL.clear, [turn(a)]);
  assertEquals(b, `${answerLead(ALL.clear)}\n\n${REST}`);
  assertEquals(chatReply(REST, ASK, ALL.excluded, [turn(a), turn(b)]), a);
  const other = answer({ yearly_revenue: 6_000_000 });
  assertEquals(chatReply(REST, ASK, other, [turn(a)]), `${answerLead(other)}\n\n${REST}`, 'the same reason with another figure');
});

Deno.test("the model's own copy of the result goes, ours stands", () => {
  const lead = answerLead(EXCLUDED);
  assertEquals(chatReply(`**Kizáró ok:** az árbevétel (2026. 11. 13-i szöveg). ${REST}`, ASK, EXCLUDED, []), `${lead}\n\n${REST}`);
  assertEquals(chatReply(`${lead}\n\n${REST}`, ASK, EXCLUDED, []).split('Kizáró ok:').length, 2);
  assertEquals(chatReply('Kizáró ok: éves árbevétel.', ASK, EXCLUDED, []), lead);
  assertEquals(chatReply('Kizáró ok: éves árbevétel', ASK, EXCLUDED, []), lead);
});

Deno.test('a claim goes out of the answer; when too little is left, our whole text is the answer', () => {
  assertEquals(chatReply(`A létszámod megfelelő. ${REST}`, 'Mikor zárul?', EXCLUDED, []), `${answerLead(EXCLUDED)}\n\n${REST}`);
  assertEquals(chatReply(`Részt vehetsz benne. ${REST}`, 'Mikor zárul?', EXCLUDED, []), `${answerLead(EXCLUDED)}\n\n${REST}`, 'a claim alone brings the lead');
  const told = [turn(answerLead(EXCLUDED))];
  for (const t of ['Megfelelsz.', 'Szia! Nincs árbevételi küszöb.', 'Igen! Pályázhatsz. Ezért add be!']) {
    for (const history of [[], told]) assertEquals(chatReply(t, ASK, EXCLUDED, history), answerText(EXCLUDED), t);
  }
  assertEquals(chatReply('Megfelelsz.', ASK, null, []), chatAnswerText(null));
  assertEquals(chatReply(`Megfelelsz. ${REST}`, ASK, null, []), `${chatAnswerText(null)}\n\n${REST}`);
  assert(!claimsEligibility(chatAnswerText(null)));
});
