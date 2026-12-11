// The app says "te" to the user everywhere. Péter's live test on 2026-12-11: the first task of a plan (our own words)
// said "nézd meg", the model's other steps "készítse elő". The chat had the rule since vc 18, the plan never did.
// Plain TypeScript, no Deno API.

export const TEGEZES_RULE =
  '- Tegezd a felhasználót, ahogy az alkalmazás is teszi (te, neked, tudsz, add meg). Magázó alakot (Ön, Önnek, tudná, adja meg, kérem) ne használj.';

/** For the action plan: the steps are instructions, so the rule shows the form on instructions. */
export const PLAN_TEGEZES_RULE =
  'Az egész tervet tegezve írd, a lépéseket is: "gyűjtsd össze", "kérj árajánlatot", "a céged". Magázó alakot ("gyűjtse össze", "kérjen árajánlatot", "Ön", "az Ön cége") sehol ne használj.';

export const TEGEZES_REMINDER =
  'Az előző változatod magázta a felhasználót. Írd meg újra úgy, hogy végig tegezed ("gyűjtsd össze", nem "gyűjtse össze").';

/** "Ön", "Önnek", "Önök": with a capital letter only, and not the start of "Önálló" or "Önerő". */
const PRONOUN = /(?<!\p{L})Ön(?:t|nek|nél|től|höz|nel|ök|öket|öknek)?(?!\p{L})/u;

/** The polite imperative of the verbs a step starts with, as the first word of a line, a list item or a sentence. */
const IMPERATIVE = new RegExp(
  `(?:^|[.!?:]\\s+|\\*\\*)[\\s>#*-]*(?:\\d+[.)]\\s*)?\\**(?:${[
    'Adja', 'Állítsa', 'Biztosítsa', 'Csatolja', 'Dolgozza', 'Döntse', 'Egyeztessen', 'Egyeztesse', 'Ellenőrizze', 'Gondoskodjon',
    'Győződjön', 'Gyűjtse', 'Gyűjtsön', 'Határozza', 'Hozza', 'Indítsa', 'Írja', 'Jelölje', 'Keresse', 'Keressen', 'Kérje', 'Kérjen',
    'Készítse', 'Készítsen', 'Küldje', 'Lépjen', 'Mérje', 'Nézze', 'Nyújtsa', 'Olvassa', 'Regisztráljon', 'Rögzítse', 'Számolja',
    'Szerezze', 'Szervezze', 'Tekintse', 'Tervezze', 'Töltse', 'Válassza', 'Vegye', 'Vizsgálja',
  ].join('|')})(?!\\p{L})`,
  'mu',
);

export function addressesFormally(text: string): boolean {
  return PRONOUN.test(text) || IMPERATIVE.test(text);
}
