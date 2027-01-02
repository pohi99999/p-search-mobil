// Round 12-31 (Stratéga 7): "Kinek szól" printed the source's list as it came.
import { audienceText } from '../audience';
import { callCodeOf } from '../eligibility';

describe('who a call is for, from the items of the source', () => {
  it.each([
    ['középvállalkozás, egyéb vállalkozás, Mikrovállalkozás, kisvállalkozás, vállalkozás', 'Mikro-, kis- és középvállalkozás, egyéb vállalkozás'],
    ['középvállalkozás, Mikrovállalkozás, kisvállalkozás', 'Mikro-, kis- és középvállalkozás'],
    ['középvállalkozás, kisvállalkozás', 'Kis- és középvállalkozás'],
    ['Mikrovállalkozás, kisvállalkozás', 'Mikro- és kisvállalkozás'],
    ['vállalkozás', 'Vállalkozás'],
    // only a private person's micro company is named here, and the call is not known: that is not every micro company
    ['középvállalkozás, egyéb vállalkozás, kisvállalkozás, mikrovállalkozás természetes személy, vállalkozás', 'Kis- és középvállalkozás, mikrovállalkozás (természetes személy), egyéb vállalkozás'],
    // the bare word means the companies the sizes do not name; it is not dropped
    ['középvállalkozás, Mikrovállalkozás, kisvállalkozás, vállalkozás', 'Mikro-, kis- és középvállalkozás, egyéb vállalkozás'],
    ['non-profit szervezet államháztartáson belül', 'Non-profit szervezet államháztartáson belül'],
    ['non-profit szervezet államháztartáson kívül, egyéb vállalkozás, non-profit szervezet államháztartáson belül, vállalkozás', 'Egyéb vállalkozás, non-profit szervezet (államháztartáson belül és kívül)'],
    ['kisvállalkozás, belföldi természetes személy', 'Kisvállalkozás, belföldi természetes személy'],
  ])('%s', (raw, said) => { expect(audienceText(raw)).toBe(said); });

  // The five calls of 2027-01-01 with the source's "mikrovállalkozás természetes személy", with the source's own items.
  it.each([
    ['GINOP_PLUSZ-1.4.3-24', 'középvállalkozás, egyéb vállalkozás, kisvállalkozás, mikrovállalkozás természetes személy, vállalkozás', 'Mikro-, kis- és középvállalkozás, egyéb vállalkozás'],
    ['GINOP_PLUSZ-1.4.4-24', 'középvállalkozás, egyéb vállalkozás, kisvállalkozás, mikrovállalkozás természetes személy, belföldi természetes személy, vállalkozás', 'Mikro-, kis- és középvállalkozás, egyéb vállalkozás, belföldi természetes személy'],
    ['GINOP_PLUSZ-1.4.5-25', 'középvállalkozás, egyéb vállalkozás, Mikrovállalkozás, kisvállalkozás, mikrovállalkozás természetes személy, vállalkozás', 'Mikro-, kis- és középvállalkozás, egyéb vállalkozás'],
    ['DIMOP_PLUSZ-1.2.3/A-24', 'középvállalkozás, kisvállalkozás, mikrovállalkozás természetes személy', 'Mikro-, kis- és középvállalkozás'],
    // no text at the source: nothing more is said than the source says
    ['2025-3.1.1-ED', 'középvállalkozás, non-profit szervezet államháztartáson kívül, egyéb vállalkozás, non-profit szervezet államháztartáson belül, kisvállalkozás, mikrovállalkozás természetes személy, belföldi természetes személy, vállalkozás', 'Kis- és középvállalkozás, mikrovállalkozás (természetes személy), egyéb vállalkozás, non-profit szervezet (államháztartáson belül és kívül), belföldi természetes személy'],
  ])('the smallest size on %s', (code, raw, said) => { expect(audienceText(raw, code)).toBe(said); });

  it('the code of the call is the one its address gives', () => {
    const url = (program: string, op: string, code: string) => `https://www.palyazat.gov.hu/palyazatok/redirect?program=${program}&op=${op}&code=${code}`;
    expect(callCodeOf(url('SZT_PLUSZ', 'DIMOP_PLUSZ', 'DIMOP_PLUSZ-1.2.3%2FA-24'))).toBe('DIMOP_PLUSZ-1.2.3/A-24');
    expect(callCodeOf(url('SZT_PLUSZ', 'GINOP_PLUSZ', 'GINOP_PLUSZ-1.4.5-25'))).toBe('GINOP_PLUSZ-1.4.5-25');
  });

  it.each([
    'Magyarországi KKV-k, minimum 3 fő statisztikai létszám, legalább egy lezárt üzleti év.',
    'kisvállalkozás, szövetkezet',
    'Kkv, legalább egy teljes lezárt éves működési múlttal.',
  ])('a text with anything else in it stays word for word: %s', (raw) => { expect(audienceText(raw)).toBe(raw); });

  it('nothing for no text', () => {
    expect(audienceText(null)).toBeNull();
    expect(audienceText('  ')).toBeNull();
  });
});
