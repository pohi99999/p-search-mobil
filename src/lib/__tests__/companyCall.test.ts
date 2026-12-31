import { isSmeCandidate } from '../candidateFilter';
import { isCompanyCall, isPublicPurpose } from '../companyCall';

// Titles and beneficiary lists as the source gives them, from the 55 open calls read on 2026-12-31.
const OUTSIDE = 'non-profit szervezet államháztartáson kívül';
const INSIDE = 'non-profit szervezet államháztartáson belül';
const MOVED: [string, string][] = [
  ['Szennyezett területek humán-egészségügyi kockázatainak csökkentése (KA)', `egyéb vállalkozás, ${INSIDE}`],
  ['Szennyezett területek humán-egészségügyi kockázatainak csökkentése (ERFA)', `egyéb vállalkozás, ${INSIDE}`],
  ['Tiszta üzemű városi-elővárosi közlekedés erősítése Budapesten és agglomerációs településein', `${OUTSIDE}, egyéb vállalkozás, ${INSIDE}, vállalkozás`],
  ['Tiszta üzemű városi-elővárosi közlekedés erősítése a fővároson és a budapesti agglomeráción kívüli településeken', `${OUTSIDE}, egyéb vállalkozás, ${INSIDE}, vállalkozás`],
  ['„Nő az esély” a közszolgáltatásokban (végső kedvezményezettek)', `${OUTSIDE}, egyéb vállalkozás, ${INSIDE}`],
  ['TEN-T vasúti és regionális intermodális közlekedés fejlesztése a 4 legszegényebb magyarországi régió területein', `${OUTSIDE}, egyéb vállalkozás, ${INSIDE}, vállalkozás`],
  ['TEN-T vasúti és regionális intermodális közlekedés fejlesztése a 4 legszegényebb magyarországi régión kívüli területeken', `${OUTSIDE}, egyéb vállalkozás, ${INSIDE}, vállalkozás`],
];

it.each(MOVED)('%s: not among the companies\' own, though the scoring still takes it', (title, eligibility_criteria) => {
  expect(isCompanyCall({ title, eligibility_criteria, amount_min: 1e8, amount_max: 1e9 })).toBe(false);
  expect(isSmeCandidate({ title, eligibility_criteria, amount_min: 1e8, amount_max: 1e9 })).toBe(true);
});

it.each([
  ['a small company beside a public body', `${INSIDE}, kisvállalkozás`],
  ['a micro company beside it', `Mikrovállalkozás, ${INSIDE}`],
  ['a medium-sized one', `középvállalkozás, ${INSIDE}`],
  ['a sole trader', `mikrovállalkozás természetes személy, ${INSIDE}`],
  ['the short name', `Kkv, ${INSIDE}`],
  ['any company, without a public body', 'egyéb vállalkozás, vállalkozás'],
  ['a non-profit outside the state budget only', OUTSIDE],
  ['no list', ''],
])('stays: %s', (_name, eligibility_criteria) => {
  expect(isPublicPurpose({ eligibility_criteria })).toBe(false);
  expect(isCompanyCall({ title: 'Gépbeszerzés', eligibility_criteria, amount_min: 1, amount_max: 2 })).toBe(true);
});

it('what the scoring leaves out stays out', () => {
  expect(isCompanyCall({ title: 'HVSZ és Közvetítők költségtérítése - technikai felhívás', eligibility_criteria: 'kisvállalkozás' })).toBe(false);
  expect(isCompanyCall({ title: 'Klaszter minősítés', eligibility_criteria: 'kisvállalkozás', amount_min: null, amount_max: null })).toBe(false);
  expect(isCompanyCall({ title: 'Katasztrófakockázat csökkentés', eligibility_criteria: INSIDE })).toBe(false);
});
