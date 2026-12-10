/**
 * The Hungarian article before a number written in digits: "az" when the number is read with a vowel first (1 egy,
 * 5 öt, 50 ötven, 500, 1000 ezer, 1 000 000 egymillió), "a" otherwise (2, 10 tíz, 100 száz, 2000 kétezer).
 * Ellenőr 10165 (b): "a 5 közül" was wrong.
 */
export function huArticleForNumber(n: number): 'a' | 'az' {
  const s = String(Math.abs(Math.trunc(n)));
  if (s[0] === '5') return 'az';
  if (s[0] === '1' && s.length % 3 === 1) return 'az';
  return 'a';
}
