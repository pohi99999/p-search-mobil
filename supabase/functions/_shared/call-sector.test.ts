import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { sectorNotice, sectorOf, sectorRule, withNotice } from './call-sector.ts';
import { claimsEligibility } from './eligibility-claims.ts';
import { addressesFormally } from './address.ts';

const link = (code: string) => `https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=${encodeURIComponent(code)}`;
const FISH = 'halászat, akvakultúra és halfeldolgozás';

Deno.test('the sector comes from the programme, or from the words of the call; otherwise we know of none', () => {
  assertEquals(sectorOf({ source_url: link('MAHOP_PLUSZ-2.4.1-26'), title: 'Termelői szervezetek létrehozásának támogatása' }), FISH);
  assertEquals(sectorOf({ source_url: link('IKOP_PLUSZ-1.1.0-23') }), 'közlekedés');
  assertEquals(sectorOf({ source_url: link('EFOP_PLUSZ-TEF-3.1.3/TEF-25') }), 'egészségügyi, szociális és köznevelési közszolgáltatás', 'read in the call');
  assertEquals(sectorOf({ source_url: null, title: 'Akvakultúra beruházás támogatása' }), FISH, 'a row without the link of the source');
  assertEquals(sectorOf({ source_url: link('DIMOP_PLUSZ-5.1.4-26'), description: 'a hazai versenyképes IKT szektor fejlesztésére irányuló Tőkeprogram' }), 'információs és kommunikációs technológia (IKT)');
  for (const g of [
    { source_url: link('GINOP_PLUSZ-2.1.3-24'), title: 'KKV-k innovációs képességének támogatása' },
    { source_url: link('2025-1.1.1-BAY_VOUCHER'), description: 'elősegítse a hazai kkv szektor innovatív fejlesztési elképzeléseit' },
    { source_url: link('GINOP_PLUSZ-2.5.2-26'), description: 'a technológiai vállalkozási szektor megerősödését; a meglévő iparágakat alakítják át' },
    { source_url: null, title: null, description: null },
  ]) assertEquals(sectorOf(g), null, JSON.stringify(g));
});

Deno.test('a sector the call only excludes is not its sector', () => {
  for (const description of ['A halászat és az akvakultúra nem támogatható.', 'Kizárt tevékenységek:\n- mezőgazdaság\n- halászat\nA cél a fejlesztés.', 'Minden ágazat, kivéve a halászat.', 'Nem nyújtható támogatás halászati tevékenységre.']) {
    assertEquals(sectorOf({ source_url: null, title: 'Gépbeszerzés', description }), null, description);
  }
  assertEquals(sectorOf({ source_url: null, title: 'Halászat fejlesztése', description: 'A halászat támogatása. Az élelmiszer-kiskereskedelem nem támogatható.' }), FISH);
});

Deno.test('the notice leaves the check to the user, claims nothing and says "te"', () => {
  for (const s of [FISH, null]) {
    const t = sectorNotice(s);
    assert(/mi nem néztük meg/.test(t) && /felhívásban/.test(t), t);
    assert(!claimsEligibility(t) && !addressesFormally(t), t);
    assert(!/kizár|nem pályázhat/i.test(t), t);
  }
  assert(!sectorRule(null).includes('ennek az ágazatnak szól'));
  assert(sectorRule('közlekedés').includes('ez a kiírásé, nem a cégé'), 'a plan once wrote the sector among the company data');
});

Deno.test("the notice stands under the plan's title, or in front of a plan without one", () => {
  assertEquals(withNotice('# Terv\n\n## Célok\n- a', 'N'), '# Terv\n\nN\n\n## Célok\n- a');
  assertEquals(withNotice('# Terv\nA cél.', 'N'), '# Terv\n\nN\n\nA cél.', 'a paragraph of its own');
  assertEquals(withNotice('## Célok\n- a', 'N'), 'N\n\n## Célok\n- a');
});
