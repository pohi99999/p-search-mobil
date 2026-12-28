// Round 12-24 (D2): the search field and the deadline filter of the full list. The descriptions are shortened from the
// public texts of real calls: none of them has the word "napelem" in it.
import type { Grant } from '../../types/database';
import { closesWithin, filterByDeadline, filterByText, relatedWords } from '../grantSearch';
import { isListedOnly, listedGrantId, listedOnly } from '../listedGrant';

const NOW = new Date(2026, 11, 24, 10, 0);
const inDays = (n: number) => new Date(2026, 11, 24 + n).toISOString();
const call = (id: string, title: string, description: string, over: Partial<Grant> = {}) =>
  listedOnly({ id, title, description, provider: null, grant_type: 'hitel', amount_min: null, amount_max: null, deadline: null, eligibility_criteria: null, source_url: null, created_at: '', ...over });

const LIST = [
  call('energy', 'Vállalkozások energiahatékonysági fejlesztéseit elősegítő hitelkonstrukció', 'Tisztán épületenergetikai fejlesztés.'),
  call('champions', 'Nemzeti Bajnokok', 'Hozzájárulás a zöld és digitális átálláshoz, a termelékenység növelése.'),
  call('fish', 'Halfeldolgozás', 'Szükséges infrastruktúra (épület, gépek, műszaki berendezések).'),
  call('loan', 'Széchenyi Mikrohitel MAX+', 'Fordítható tárgyi eszközök beszerzésére.'),
  call('training', 'Bűnügyi adatcsere terén szakmai továbbképzések', 'Rendvédelmi szektor.', { grant_type: 'Vissza nem térítendő támogatás (VNT)' }),
  call('border', 'A határigazgatás informatikai rendszerei', 'Pénzügyi eszköz.'),
];
const found = (q: string) => filterByText(LIST, q).map((m) => m.grant_id);

describe('the search field', () => {
  it('napelem, gép, képzés: the calls about them, and not the others', () => {
    expect(found('napelem')).toEqual(['energy', 'champions']);
    expect(found('gép')).toEqual(['champions', 'fish', 'loan']);
    expect(found('képzés')).toEqual(['training']);
  });

  it('accents, capitals and spaces do not matter', () => {
    for (const q of ['KÉPZÉS', 'kepzes', '  Képzés ']) expect(found(q)).toEqual(['training']);
    expect(found('')).toHaveLength(LIST.length);
    expect(found('   ')).toHaveLength(LIST.length);
  });

  it('every word must be there; an unknown word finds nothing', () => {
    expect(found('zöld bajnokok')).toEqual(['champions']);
    expect(found('zöld halfeldolgozás')).toEqual([]);
    expect(found('zorbaxquil')).toEqual([]);
  });

  it('the kind is found by the word on its label too', () => {
    expect(found('támogatás')).toContain('training');
    expect(found('hitel')).not.toContain('training');
  });

  it('says which other words it looked for, and only then', () => {
    expect(relatedWords('napelem')).toEqual(['energia', 'zöld']);
    expect(relatedWords('gép')).toEqual(['berendezés', 'tárgyi eszköz', 'termelékenység', 'beruházás']);
    expect(relatedWords('képzés')).toEqual([]);
    // a computer is not a machine tool, and an automatic something is not a car
    expect(relatedWords('számítógép')).toEqual(['digitális', 'informatika']);
    expect(relatedWords('automatizálás')).toEqual([]);
    expect(relatedWords('')).toEqual([]);
  });
});

describe('the deadline filter', () => {
  const grant = (over: Partial<Grant>) => call('x', 'X', '', over).grants;
  it('counts the last day in, and leaves out what has no deadline or cannot be submitted yet', () => {
    expect(closesWithin(grant({ deadline: inDays(0) }), 30, NOW)).toBe(true);
    expect(closesWithin(grant({ deadline: inDays(30) }), 30, NOW)).toBe(true);
    expect(closesWithin(grant({ deadline: inDays(31) }), 30, NOW)).toBe(false);
    expect(closesWithin(grant({ deadline: inDays(31) }), 90, NOW)).toBe(true);
    expect(closesWithin(grant({ deadline: null }), 90, NOW)).toBe(false);
    expect(closesWithin(grant({ deadline: inDays(80), opens_at: inDays(20) }), 90, NOW)).toBe(false);
  });

  it('no choice keeps every call', () => {
    expect(filterByDeadline(LIST, null, NOW)).toBe(LIST);
    expect(filterByDeadline(LIST, 90, NOW)).toEqual([]);
  });
});

describe('a call with no match', () => {
  it('has an id of its own kind, which no stored match can have', () => {
    expect(isListedOnly(LIST[0])).toBe(true);
    expect(listedGrantId(LIST[0].id)).toBe('energy');
    expect(isListedOnly({ id: '00000000-0000-4000-8000-000000000100' })).toBe(false);
  });
});
