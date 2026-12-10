-- Five sentences of "Ezt még nézd meg" corrected after the second check of the call texts (round 12-10, C3; text by
-- Stratéga, verified by Ellenőr 2026-12-10): the old ones said more, or less, than the call does. Only the sentence
-- changes; the quote, the page and the other rows stay. Runs after 20261210180000_eligibility.sql, in the same go.
-- Test: supabase/tests/eligibility.pglite.mjs (npm run test:sql), which also runs the rollback below.
--
-- ROLLBACK (the sentences of 20261210180000; not needed when that migration is rolled back too):
--   UPDATE public.grant_call_checks AS c SET sentence = v.sentence FROM (VALUES
--     ('GINOP_PLUSZ-2.1.3-24', 1, 'A kért támogatás nem lehet több a cég saját tőkéjénél, ezért legalább 30 millió Ft saját tőke kell.'),
--     ('GINOP_PLUSZ-2.1.3-24', 4, 'Ne kezdd el a beadás előtt: a már megkezdett projektre nem kérhetsz támogatást.'),
--     ('KEHOP_PLUSZ-5.1.0-26', 2, 'Két célra kérhető: az egyiknél legalább 30% energiát kell megtakarítani, a másiknál meg kell tartani a munkahelyeket.'),
--     ('KEHOP_PLUSZ-4.1.6-25', 3, 'Gáz-, szén- vagy vegyes tüzelésű berendezés vételére és felújítására nem jár.'),
--     ('2025-1.1.1-BAY_VOUCHER', 4, 'Csak újdonságra jár: új terméket, prototípust, technológiát vagy szolgáltatást kell fejleszteni.')
--   ) AS v(call_code, position, sentence) WHERE c.call_code = v.call_code AND c.position = v.position;

DO $$
DECLARE
  changed integer;
BEGIN
  UPDATE public.grant_call_checks AS c SET sentence = v.sentence FROM (VALUES
    ('GINOP_PLUSZ-2.1.3-24', 1, 'A kért támogatás nem lehet több a cég saját tőkéjénél: a 4. és 5. szakaszban ehhez legalább 30 millió Ft saját tőke kell.'),
    ('GINOP_PLUSZ-2.1.3-24', 4, 'Ne kezdd el a beadás előtt, mert a már megkezdett projektre nem jár támogatás; az előkészítés még nem számít kezdésnek.'),
    ('KEHOP_PLUSZ-5.1.0-26', 2, 'Technológiaváltásnál kevesebb üvegházgáz, energiahatékonyságnál legalább 30% megtakarítás, zöld bővítésnél a munkahelyek megtartása kell.'),
    ('KEHOP_PLUSZ-4.1.6-25', 3, 'Gáz-, szén- vagy vegyes tüzelésű fűtésre, hűtésre, melegvízre nem jár, hőszivattyúra pedig csak más fejlesztéssel együtt.'),
    ('2025-1.1.1-BAY_VOUCHER', 4, 'Csak tudományos vagy műszaki újdonságra jár: új termék, prototípus, technológia vagy szolgáltatás fejlesztésére.')
  ) AS v(call_code, position, sentence) WHERE c.call_code = v.call_code AND c.position = v.position;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 5 THEN
    RAISE EXCEPTION 'eligibility sentences: 5 rows expected, % found', changed;
  END IF;
END;
$$;
