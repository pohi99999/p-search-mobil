// "Kinek szól" on a call's details. The source lists who may apply as separate items of a fixed vocabulary, in no order:
// "középvállalkozás, egyéb vállalkozás, Mikrovállalkozás, kisvállalkozás, vállalkozás". Said as a person would, with
// nothing left out. A text that is not made of those items only (a hand-written one) stays as it is. Pure module.

const SIZES = [['mikrovállalkozás', 'mikro'], ['kisvállalkozás', 'kis'], ['középvállalkozás', 'közép']] as const;
const INSIDE = 'non-profit szervezet államháztartáson belül';
const OUTSIDE = 'non-profit szervezet államháztartáson kívül';
// The source's second name for the smallest size. It was said as "mikrovállalkozás (természetes személy)", which reads as
// a private person; the calls' own texts give the money to companies and sole traders only (2027-01-01).
const PERSON_MICRO = 'mikrovállalkozás természetes személy';
const PERSON = 'belföldi természetes személy';
const KNOWN = new Set<string>([...SIZES.map(([item]) => item), 'egyéb vállalkozás', 'vállalkozás', PERSON_MICRO, INSIDE, OUTSIDE, PERSON]);

// "mikro-, kis- és középvállalkozás", "kis- és középvállalkozás", "kisvállalkozás"
function sizesText(stems: string[]): string | null {
  if (stems.length === 0) return null;
  const last = `${stems[stems.length - 1]}vállalkozás`;
  const before = stems.slice(0, -1).map((s) => `${s}-`);
  return before.length ? `${before.join(', ')} és ${last}` : last;
}

export function audienceText(raw: string | null | undefined): string | null {
  const text = raw?.trim();
  if (!text) return null;
  const items = new Set(text.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean));
  if (![...items].every((item) => KNOWN.has(item))) return text;
  if (items.has(PERSON_MICRO)) items.add('mikrovállalkozás');
  const sizes = sizesText(SIZES.filter(([item]) => items.has(item)).map(([, stem]) => stem));
  // The bare "vállalkozás" beside a named size means every other company; alone it stays as it is.
  const named = sizes !== null || items.has('egyéb vállalkozás');
  const company = items.has('egyéb vállalkozás') || (named && items.has('vállalkozás')) ? 'egyéb vállalkozás' : items.has('vállalkozás') ? 'vállalkozás' : null;
  const nonProfit = items.has(INSIDE) && items.has(OUTSIDE)
    ? 'non-profit szervezet (államháztartáson belül és kívül)'
    : [INSIDE, OUTSIDE].find((item) => items.has(item)) ?? null;
  const said = [sizes, company, nonProfit, items.has(PERSON) ? PERSON : null].filter(Boolean).join(', ');
  return said.charAt(0).toUpperCase() + said.slice(1);
}
