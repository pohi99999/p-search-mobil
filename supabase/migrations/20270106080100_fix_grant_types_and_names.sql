-- Five rows that say something else than the source (card addebf0b, Marveen 15667).
--
-- 1. Two calls are a loan and a non-refundable part in one operation, but the source's type field only says loan, so
--    the app showed a plain loan. Read in the calls' own text on 2027-01-01:
--      DIMOP Plusz-1.2.3/A-24, in force from 2024-12-05, pages 1-2: "Éven túli lejáratú beruházási típusú hitel vissza
--      nem térítendő támogatással egyműveletben kombinálva"; 3-20 million Ft, "melynek maximum 50%-a igényelhető vissza
--      nem térítendő támogatásként". https://www.palyazat.gov.hu/api/download/675ae373150a9817966bc359
--      KEHOP Plusz-5.1.0-26 (JTF), in force from 2026-10-31, page 5, section 4.1: "A Finanszírozási összeg maximum 50%-a
--      igényelhető vissza nem térítendő támogatásként".
--      https://hbkik.hu/wp-content/uploads/2026/10/kehop-plusz-510-25-jtf-felhivas.pdf
--    The value is the one the source itself uses for such a call (GINOP Plusz-1.4.5-25). From now on the loader gives
--    it by rule (mapTender.grantTypeOf).
-- 2. Three calls have another name at the source, and the maximum of two of them is 250 million Ft there, not 150
--    (the call texts say 250 too, see grant_windows). The refresh of 20270106080000 cannot carry these over by itself:
--    nothing recorded what the source said when they were loaded.
--
-- Each row is matched by its exact current values, so the migration is idempotent and leaves a row alone that was
-- changed since. Only title, grant_type and amount_max move. After it, rebuild the search chunks of the rows it
-- changed: backfill-grant-chunks {"mode": "regenerate", "grant_ids": [...], "dry_run": false}.
-- Tests: supabase/tests/grant-source-values.pglite.mjs, which also runs the rollback below.
--
-- ROLLBACK, part 1 (before it, put back the previous ingest-grants-daily, or the next load gives the type again):
--   UPDATE public.grants SET grant_type = 'Pénzügyi eszköz– hitel'
--    WHERE grant_type = 'Vissza nem térítendő és hitel' AND (source_url LIKE '%&code=DIMOP_PLUSZ-1.2.3\%2FA-24' OR source_url LIKE '%&code=KEHOP_PLUSZ-5.1.0-26');
-- ROLLBACK, part 2:
--   UPDATE public.grants SET title = 'KKV Technológia Plusz Hitelprogram', amount_max = 150000000
--    WHERE source_url LIKE '%&code=GINOP_PLUSZ-1.4.3-24' AND title = 'Ganz Ábrahám Európai Uniós Vállalati Hitelprogram - KKV Technológia Plusz';
--   UPDATE public.grants SET title = 'KKV Technológia Plusz Budapest Hitelprogram', amount_max = 150000000
--    WHERE source_url LIKE '%&code=GINOP_PLUSZ-1.4.4-24' AND title = 'Ganz Ábrahám Európai Uniós Vállalati Hitelprogram - KKV Technológia Budapest Plusz';
--   UPDATE public.grants SET title = 'Nemzeti Bajnokok – Zöld és digitális átállást célzó egyműveletes kombinált Hitelprogram'
--    WHERE source_url LIKE '%&code=GINOP_PLUSZ-1.4.5-25' AND title = 'Ganz Ábrahám Európai Uniós Vállalati Hitelprogram - Nemzeti Bajnokok';

DO $$
DECLARE
  n integer;
  base constant text := 'https://www.palyazat.gov.hu/palyazatok/redirect?program=Sz%C3%A9chenyi%20Terv%20Plusz&op=';
BEGIN
  UPDATE public.grants
     SET grant_type = 'Vissza nem térítendő és hitel'
   WHERE source_url IN (base || 'DIMOP_PLUSZ&code=DIMOP_PLUSZ-1.2.3%2FA-24', base || 'KEHOP_PLUSZ&code=KEHOP_PLUSZ-5.1.0-26')
     AND grant_type = 'Pénzügyi eszköz– hitel';
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE NOTICE 'combined loan and grant: % row(s) fixed', n;

  UPDATE public.grants g
     SET title = f.new_title, amount_max = f.new_max
    FROM (VALUES
      ('GINOP_PLUSZ-1.4.3-24', 'KKV Technológia Plusz Hitelprogram', 150000000::bigint,
       'Ganz Ábrahám Európai Uniós Vállalati Hitelprogram - KKV Technológia Plusz', 250000000::bigint),
      ('GINOP_PLUSZ-1.4.4-24', 'KKV Technológia Plusz Budapest Hitelprogram', 150000000,
       'Ganz Ábrahám Európai Uniós Vállalati Hitelprogram - KKV Technológia Budapest Plusz', 250000000),
      ('GINOP_PLUSZ-1.4.5-25', 'Nemzeti Bajnokok – Zöld és digitális átállást célzó egyműveletes kombinált Hitelprogram', 1000000000,
       'Ganz Ábrahám Európai Uniós Vállalati Hitelprogram - Nemzeti Bajnokok', 1000000000)
    ) AS f(code, old_title, old_max, new_title, new_max)
   WHERE g.source_url = base || 'GINOP_PLUSZ&code=' || f.code AND g.title = f.old_title AND g.amount_max = f.old_max;
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE NOTICE 'renamed at the source: % row(s) fixed', n;
END;
$$;
