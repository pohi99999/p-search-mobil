// Round 12-31 (Stratéga 7): "Kinek szól" printed the source's list as it came.
import { audienceText } from '../audience';

describe('who a call is for, from the items of the source', () => {
  it.each([
    ['középvállalkozás, egyéb vállalkozás, Mikrovállalkozás, kisvállalkozás, vállalkozás', 'Mikro-, kis- és középvállalkozás, egyéb vállalkozás'],
    ['középvállalkozás, Mikrovállalkozás, kisvállalkozás', 'Mikro-, kis- és középvállalkozás'],
    ['középvállalkozás, kisvállalkozás', 'Kis- és középvállalkozás'],
    ['Mikrovállalkozás, kisvállalkozás', 'Mikro- és kisvállalkozás'],
    ['vállalkozás', 'Vállalkozás'],
    // only a private person's micro company is named here: that is not every micro company
    ['középvállalkozás, egyéb vállalkozás, kisvállalkozás, mikrovállalkozás természetes személy, vállalkozás', 'Kis- és középvállalkozás, mikrovállalkozás (természetes személy), egyéb vállalkozás'],
    // the bare word means the companies the sizes do not name; it is not dropped
    ['középvállalkozás, Mikrovállalkozás, kisvállalkozás, vállalkozás', 'Mikro-, kis- és középvállalkozás, egyéb vállalkozás'],
    ['non-profit szervezet államháztartáson belül', 'Non-profit szervezet államháztartáson belül'],
    ['non-profit szervezet államháztartáson kívül, egyéb vállalkozás, non-profit szervezet államháztartáson belül, vállalkozás', 'Egyéb vállalkozás, non-profit szervezet (államháztartáson belül és kívül)'],
    ['kisvállalkozás, belföldi természetes személy', 'Kisvállalkozás, belföldi természetes személy'],
  ])('%s', (raw, said) => { expect(audienceText(raw)).toBe(said); });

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
