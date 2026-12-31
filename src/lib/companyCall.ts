// Which open calls stand under "Nyitott kiírások cégeknek" (P-Search round 12-31, Stratéga 5, Marveen 15429). The scoring's
// rule (candidateFilter.ts) keeps a call as soon as any beneficiary is not a public body, so rail, city transport and soil
// clean-up calls stood among the companies' own: their list names a public body and "vállalkozás", never a small one.
// This file is the list's and the home's number only. The scoring runs on the server by its own rule, which did not change.
import { isSmeCandidate, type CandidateFields } from './candidateFilter';

const PUBLIC_BODY_RE = /államháztartáson\s+belül|költségvetési\s+szerv/i;
/** The source's own names: "Mikrovállalkozás", "mikrovállalkozás természetes személy", "kisvállalkozás", "középvállalkozás", "Kkv". */
const SMALL_COMPANY_RE = /mikro|kisvállalk|középvállalk|\bkkv/i;

/** A public body may apply, and no micro, small or medium-sized company is named. No list at all proves nothing. */
export function isPublicPurpose(g: Pick<CandidateFields, 'eligibility_criteria'>): boolean {
  const beneficiaries = String(g.eligibility_criteria ?? '');
  return PUBLIC_BODY_RE.test(beneficiaries) && !SMALL_COMPANY_RE.test(beneficiaries);
}

/** The one rule of the list "for companies" and of the number that leads to it, so the two always agree. */
export const isCompanyCall = (g: CandidateFields): boolean => isSmeCandidate(g) && !isPublicPurpose(g);
