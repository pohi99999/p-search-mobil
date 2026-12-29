import { ABBREVIATIONS, EBITDA_MEANING, abbreviationNote, abbreviationsIn, providerLabel } from '../glossary';
import { COMPUTED_EBITDA_NOTE } from '../../../supabase/functions/process-master-document/statement';

// Round 2026-12-29, P5: "one thing one name, and the jargon in plain words" (Stratéga 12-28, items 9 and 13).
describe('glossary', () => {
  describe('providerLabel: the issuer without the database code\'s underscore', () => {
    // Every issuer value of the 70 grants exported on 2026-12-11, and what the reader sees.
    it.each([
      ['Széchenyi Terv Plusz / GINOP_PLUSZ', 'Széchenyi Terv Plusz / GINOP Plusz'],
      ['Széchenyi Terv Plusz / KEHOP_PLUSZ', 'Széchenyi Terv Plusz / KEHOP Plusz'],
      ['Széchenyi Terv Plusz / DIMOP_PLUSZ', 'Széchenyi Terv Plusz / DIMOP Plusz'],
      ['Széchenyi Terv Plusz / HAVE_PLUSZ', 'Széchenyi Terv Plusz / HAVE Plusz'],
      ['Széchenyi Terv Plusz / IKOP_PLUSZ', 'Széchenyi Terv Plusz / IKOP Plusz'],
      ['Széchenyi Terv Plusz / MAHOP_PLUSZ', 'Széchenyi Terv Plusz / MAHOP Plusz'],
      ['Széchenyi Terv Plusz / EFOP_PLUSZ', 'Széchenyi Terv Plusz / EFOP Plusz'],
      ['Széchenyi Terv Plusz / BBA_PLUSZ', 'Széchenyi Terv Plusz / BBA Plusz'],
      ['Széchenyi Terv Plusz / EFOP_PLUSZ-TEF', 'Széchenyi Terv Plusz / EFOP Plusz-TEF'],
      ['KAVOSZ Zrt. / Nemzetgazdasági Minisztérium (Széchenyi Kártya Program MAX+)', 'KAVOSZ Zrt. / Nemzetgazdasági Minisztérium (Széchenyi Kártya Program MAX+)'],
      ['NKFIA / 2025', 'NKFIA / 2025'],
      ['NCC-HU / SSNS-NCC-HU', 'NCC-HU / SSNS-NCC-HU'],
      ['Nemzetgazdasági Minisztérium', 'Nemzetgazdasági Minisztérium'],
      ['BAY program / 2025-BAY', 'BAY program / 2025-BAY'],
      ['Nemzetgazdasági Minisztérium / Széchenyi Terv Plusz, DIMOP Plusz', 'Nemzetgazdasági Minisztérium / Széchenyi Terv Plusz, DIMOP Plusz'],
    ])('%s -> %s', (stored, shown) => {
      expect(providerLabel(stored)).toBe(shown);
      expect(providerLabel(stored)).not.toContain('_');
    });

    it('an unknown code stays readable: only the underscore goes, nothing is added or looked up', () => {
      expect(providerLabel('UJ_PROGRAM_2027')).toBe('UJ PROGRAM 2027');
      expect(providerLabel('GINOP_PLUSZ-2.1.3-24')).toBe('GINOP Plusz-2.1.3-24');
      // "PLUSZ" inside a longer word is not the programme's "Plusz".
      expect(providerLabel('X_PLUSZOS')).toBe('X PLUSZOS');
      expect(providerLabel('GINOP Plusz')).toBe('GINOP Plusz');
    });

    it('nothing to show without an issuer', () => {
      expect(providerLabel(null)).toBeNull();
      expect(providerLabel(undefined)).toBeNull();
      expect(providerLabel('   ')).toBeNull();
    });
  });

  describe('abbreviationNote: the listing\'s abbreviations in plain words', () => {
    it('KKV and K+F+I, as the grants\' titles write them, with a suffix too', () => {
      expect(abbreviationNote('KKV-k innovációs képességének támogatása')).toBe('KKV: kis- és középvállalkozás.');
      expect(abbreviationNote('KKV-k számára nyújtandó K+F+I szolgáltatások'))
        .toBe('KKV: kis- és középvállalkozás. K+F+I: kutatás, fejlesztés és innováció.');
      expect(abbreviationNote('Vállalati K+F+I tevékenység', null, undefined)).toBe('K+F+I: kutatás, fejlesztés és innováció.');
      expect(abbreviationNote('A (KKV) szektor', '')).toBe('KKV: kis- és középvállalkozás.');
    });

    it('each once and in one order, wherever and however often they stand', () => {
      expect(abbreviationsIn('K+F+I a KKV-knak', 'KKV, KKV, K+F+I').map((a) => a.short)).toEqual(['KKV', 'K+F+I']);
      expect(abbreviationNote(null, 'Leírás', 'Kinek szól: KKV')).toBe('KKV: kis- és középvállalkozás.');
    });

    it('nothing where there is nothing to explain: another word, lower case, a longer formula', () => {
      for (const text of ['Eszközbeszerzés mikrovállalkozásoknak', 'AKKV program', 'KKVK', 'KKV2', 'kkv', 'K+F', 'K+F+I+O', 'AK+F+I', '']) {
        expect([text, abbreviationNote(text)]).toEqual([text, null]);
      }
      expect(abbreviationNote()).toBeNull();
      expect(abbreviationNote(null, undefined)).toBeNull();
    });

    it('the list itself: two entries, the meanings as written', () => {
      expect(ABBREVIATIONS.map((a) => [a.short, a.long])).toEqual([
        ['KKV', 'kis- és középvállalkozás'],
        ['K+F+I', 'kutatás, fejlesztés és innováció'],
      ]);
    });
  });

  it('the EBITDA is said the way the statement reader computes it', () => {
    expect(EBITDA_MEANING).toBe('üzemi eredmény + értékcsökkenés');
    expect(COMPUTED_EBITDA_NOTE).toContain(EBITDA_MEANING);
  });
});
