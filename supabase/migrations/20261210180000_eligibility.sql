-- Quick check of the hard conditions of a call (round 12-10, C3; rule table by Stratéga, verified by Ellenőr 2026-12-10).
--
-- It shows what surely rules a company out of a call, what is missing to tell, and never that the company may apply.
-- This adds, without touching any existing value:
--   1. business_profiles: the answers the check needs, all nullable ("not given"). employee_count stays: nobody knows
--      whether it is today's headcount or the last closed year's average, and the calls ask for the latter
--      (avg_headcount). operating_result is never worked out from ebitda: empty means "we do not know";
--   2. public.grant_call_texts: the nine calls as read on 2026-12-10;
--   3. public.grant_call_rules: the hard conditions per call with the sentence and its page. applies = false means the
--      text was read and has no such condition;
--   4. public.grant_call_checks: what the check does not look at ("Ezt még nézd meg").
-- The three tables are kept by hand: a correction is a new migration of rows.
--
-- The rules on operating result and equity are in, but switched off (active = false) until Ellenőr has verified them.
-- Switching them on needs no code, and the sentence on the same condition leaves "Ezt még nézd meg" by itself:
--   UPDATE public.grant_call_rules SET active = true WHERE condition IN ('operating_result', 'equity');
--
-- The row-level policies of business_profiles (own row only) cover the new columns; the tables are read-only for
-- signed-in users, as public.grant_windows. Deploy order: this migration, then the functions and the app reading it.
-- Tests: supabase/tests/eligibility.pglite.mjs (npm run test:sql), which also runs the rollback below.
--
-- ROLLBACK (first put back the app and the functions that do not read them; the answers given until then are lost):
--   DROP TABLE IF EXISTS public.grant_call_checks;
--   DROP TABLE IF EXISTS public.grant_call_rules;
--   DROP TABLE IF EXISTS public.grant_call_texts;
--   DROP TRIGGER IF EXISTS set_business_profiles_closed_years_on ON public.business_profiles;
--   DROP FUNCTION IF EXISTS public.set_closed_years_on();
--   ALTER TABLE public.business_profiles DROP COLUMN IF EXISTS avg_headcount, DROP COLUMN IF EXISTS closed_years,
--     DROP COLUMN IF EXISTS closed_years_on, DROP COLUMN IF EXISTS project_county, DROP COLUMN IF EXISTS company_size,
--     DROP COLUMN IF EXISTS legal_form, DROP COLUMN IF EXISTS operating_result;

ALTER TABLE public.business_profiles
  ADD COLUMN IF NOT EXISTS avg_headcount numeric CHECK (avg_headcount >= 0),
  ADD COLUMN IF NOT EXISTS closed_years integer CHECK (closed_years >= 0),
  ADD COLUMN IF NOT EXISTS closed_years_on date,
  ADD COLUMN IF NOT EXISTS project_county text CHECK (project_county IN (
    'Budapest', 'Bács-Kiskun', 'Baranya', 'Békés', 'Borsod-Abaúj-Zemplén', 'Csongrád-Csanád', 'Fejér', 'Győr-Moson-Sopron',
    'Hajdú-Bihar', 'Heves', 'Jász-Nagykun-Szolnok', 'Komárom-Esztergom', 'Nógrád', 'Pest', 'Somogy', 'Szabolcs-Szatmár-Bereg',
    'Tolna', 'Vas', 'Veszprém', 'Zala')),
  ADD COLUMN IF NOT EXISTS company_size text CHECK (company_size IN ('micro', 'small', 'medium', 'large')),
  ADD COLUMN IF NOT EXISTS legal_form text CHECK (legal_form IN ('company', 'sole_company', 'sole_trader', 'nonprofit_company', 'other')),
  ADD COLUMN IF NOT EXISTS operating_result numeric;

COMMENT ON COLUMN public.business_profiles.avg_headcount IS 'Average statistical headcount of the last closed business year. 0 is a real value, NULL = not given.';
COMMENT ON COLUMN public.business_profiles.closed_years IS 'Number of full, closed business years, as the user answered on closed_years_on.';
COMMENT ON COLUMN public.business_profiles.closed_years_on IS 'The day closed_years was given (trigger): after a New Year the count may be one more.';
COMMENT ON COLUMN public.business_profiles.project_county IS 'Where the project would be carried out, not the seat. Budapest is not part of Pest.';
COMMENT ON COLUMN public.business_profiles.company_size IS 'The company''s own statement, together with its linked and partner enterprises. Never computed.';
COMMENT ON COLUMN public.business_profiles.legal_form IS 'company = Kft., Bt., Kkt., Zrt., Nyrt.; sole_company = egyéni cég (228); sole_trader = egyéni vállalkozó (231).';
COMMENT ON COLUMN public.business_profiles.operating_result IS 'Operating result (üzemi eredmény, Ft) of the last closed year. Not EBITDA, and never worked out from it.';

CREATE OR REPLACE FUNCTION public.set_closed_years_on()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.closed_years_on := CASE WHEN NEW.closed_years IS NULL THEN NULL ELSE (now() AT TIME ZONE 'Europe/Budapest')::date END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.set_closed_years_on() FROM PUBLIC, anon, authenticated;

-- Fires whenever the column is in the write, changed or not: saving the form with the same number confirms it again.
DROP TRIGGER IF EXISTS set_business_profiles_closed_years_on ON public.business_profiles;
CREATE TRIGGER set_business_profiles_closed_years_on
  BEFORE INSERT OR UPDATE OF closed_years ON public.business_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_closed_years_on();

CREATE TABLE IF NOT EXISTS public.grant_call_texts (
  call_code text PRIMARY KEY,
  document_url text NOT NULL,
  document_title text NOT NULL,
  document_date date NOT NULL,
  checked_on date NOT NULL
);
COMMENT ON TABLE public.grant_call_texts IS 'The calls whose text was read for the quick check. call_code is the code in grants.source_url (…&code=), decoded.';
COMMENT ON COLUMN public.grant_call_texts.document_date IS 'When the source published this version of the text. A newer version is not noticed by itself.';

CREATE TABLE IF NOT EXISTS public.grant_call_rules (
  call_code text NOT NULL REFERENCES public.grant_call_texts(call_code) ON DELETE CASCADE,
  condition text NOT NULL CHECK (condition IN ('headcount', 'closed_years', 'location', 'size', 'legal_form', 'revenue', 'operating_result', 'equity')),
  active boolean NOT NULL DEFAULT true,
  applies boolean NOT NULL,
  min_value bigint,
  accepted text[],
  refused text[],
  requirement text,
  derived_note text,
  undecided_note text,
  quote text NOT NULL,
  quote_page integer NOT NULL,
  PRIMARY KEY (call_code, condition),
  -- A rule that applies says what it asks for in the form its condition is compared; one that does not carries nothing.
  CHECK (CASE
    WHEN NOT applies THEN min_value IS NULL AND accepted IS NULL AND refused IS NULL AND requirement IS NULL
    WHEN condition NOT IN ('location', 'size', 'legal_form') THEN min_value IS NOT NULL AND accepted IS NULL AND refused IS NULL AND requirement IS NOT NULL
    ELSE min_value IS NULL AND (accepted IS NOT NULL OR refused IS NOT NULL) AND requirement IS NOT NULL
  END)
);
COMMENT ON TABLE public.grant_call_rules IS 'The hard conditions of a call, kept by hand from its text. A value on neither list: refused when refused is NULL, accepted when accepted is NULL, else undecided.';
COMMENT ON COLUMN public.grant_call_rules.active IS 'false = not verified yet: neither the app nor the search uses the row.';
COMMENT ON COLUMN public.grant_call_rules.derived_note IS 'Set when the text does not state the value itself: how it was worked out.';

CREATE TABLE IF NOT EXISTS public.grant_call_checks (
  call_code text NOT NULL REFERENCES public.grant_call_texts(call_code) ON DELETE CASCADE,
  position integer NOT NULL,
  sentence text NOT NULL,
  condition text CHECK (condition IN ('headcount', 'closed_years', 'location', 'size', 'legal_form', 'revenue', 'operating_result', 'equity')),
  quote text NOT NULL,
  quote_page integer NOT NULL,
  PRIMARY KEY (call_code, position)
);
COMMENT ON TABLE public.grant_call_checks IS 'Conditions of a call the quick check does not look at, in the words the app shows.';
COMMENT ON COLUMN public.grant_call_checks.condition IS 'The rule that says the same: while that rule is active, the sentence is not shown.';

ALTER TABLE public.grant_call_texts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grant_call_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grant_call_checks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS grant_call_texts_read ON public.grant_call_texts;
CREATE POLICY grant_call_texts_read ON public.grant_call_texts FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS grant_call_rules_read ON public.grant_call_rules;
CREATE POLICY grant_call_rules_read ON public.grant_call_rules FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS grant_call_checks_read ON public.grant_call_checks;
CREATE POLICY grant_call_checks_read ON public.grant_call_checks FOR SELECT TO authenticated USING (true);
REVOKE ALL ON public.grant_call_texts, public.grant_call_rules, public.grant_call_checks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.grant_call_texts, public.grant_call_rules, public.grant_call_checks TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.grant_call_texts, public.grant_call_rules, public.grant_call_checks TO service_role;

INSERT INTO public.grant_call_texts (call_code, document_url, document_title, document_date, checked_on)
VALUES
  ('2025-1.1.1-BAY_VOUCHER', 'https://www.palyazat.gov.hu/api/download/6b0ff840f16fc08a5e0f31a9',
   'PÁLYÁZATI FELHÍVÁS_BAY_VOUCHER mod20261120.pdf', '2026-12-02', '2026-12-10'),
  ('GINOP_PLUSZ-2.1.3-24', 'https://www.palyazat.gov.hu/api/download/6af6eb3af16fc08a5e0d9e07',
   'GINOP Plusz_213_24_felhívás.pdf', '2026-11-13', '2026-12-10'),
  ('GINOP_PLUSZ-1.4.3-24', 'https://www.palyazat.gov.hu/api/download/6acf6dbc98a36bf3cec5e62f',
   'Felhívás_GINOP Plusz-1.4.3-24_v12.pdf', '2026-10-14', '2026-12-10'),
  ('GINOP_PLUSZ-1.4.4-24', 'https://www.palyazat.gov.hu/api/download/6afac4d9a119fc786303830b',
   'GINOP Plusz-1.4.4-24 Felhívás_v6_.pdf', '2026-11-16', '2026-12-10'),
  ('GINOP_PLUSZ-1.4.5-25', 'https://www.palyazat.gov.hu/api/download/6af2f13d07bee1479ee6477a',
   'GINOP Plusz-1.4.5-25 Felhívás_v4.pdf', '2026-11-10', '2026-12-10'),
  ('DIMOP_PLUSZ-1.2.3/A-24', 'https://www.palyazat.gov.hu/api/download/675ae373150a9817966bc359',
   'DIMOP_Plusz_1.2.3_A-24_Felhivas_modositas.pdf', '2024-12-06', '2026-12-10'),
  ('DIMOP_PLUSZ-1.2.3/B-24', 'https://www.palyazat.gov.hu/api/download/675ae373150a9817966bc356',
   'DIMOP_Plusz_1.2.3_B-24 Felhivas_modositas.pdf', '2024-12-06', '2026-12-10'),
  ('KEHOP_PLUSZ-4.1.6-25', 'https://www.palyazat.gov.hu/api/download/693a67f1e1926939db370d0d',
   'KEHOP Plusz-4.1.6-25 Felhívás (Hatályos 2025.12.19-től).pdf', '2025-12-11', '2026-12-10'),
  ('KEHOP_PLUSZ-5.1.0-26', 'https://www.palyazat.gov.hu/api/download/6ae0b738e882f637d22ea4e4',
   'KEHOP Plusz-5.1.0-25_JTF_Felhívás.pdf', '2026-10-27', '2026-12-10')
ON CONFLICT (call_code) DO UPDATE SET document_url = EXCLUDED.document_url, document_title = EXCLUDED.document_title,
  document_date = EXCLUDED.document_date, checked_on = EXCLUDED.checked_on;

INSERT INTO public.grant_call_rules
  (call_code, condition, active, applies, min_value, accepted, refused, requirement, derived_note, undecided_note, quote, quote_page)
VALUES
  ('2025-1.1.1-BAY_VOUCHER', 'headcount', true, true, 2, NULL, NULL, 'legalább 2 fő',
   NULL, NULL,
   'A vállalkozásnak a 2025. évi teljes (365 nap) üzleti évre vonatkozó, közzétett éves beszámolója szerinti átlagos statisztikai állományi létszáma nem lehet kevesebb 2 főnél.', 7),
  ('2025-1.1.1-BAY_VOUCHER', 'closed_years', true, true, 2, NULL, NULL, 'legalább 2 teljes év',
   NULL, NULL,
   'minimum 2 teljes (365 nap), lezárt üzleti évre vonatkozó, jóváhagyott és közzétett beszámolóval rendelkeznek.', 7),
  ('2025-1.1.1-BAY_VOUCHER', 'location', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A projekt megvalósítási helyszíne a Támogatást igénylőnek az Igazságügyi Minisztérium Céginformációs és az Elektronikus Cégeljárásban Közreműködő Szolgálat honlapján elérhető, tárolt cégkivonatában bejegyzett magyarországi székhelye, telephelye vagy fióktelepe lehet.', 10),
  ('2025-1.1.1-BAY_VOUCHER', 'size', true, true, NULL, ARRAY['micro', 'small', 'medium'], NULL, 'mikro-, kis- vagy középvállalkozás',
   NULL, NULL,
   'KKV-nak minősülnek, valamint 113, 114, 116, 117 vagy 141 GFO kóddal rendelkeznek,', 7),
  ('GINOP_PLUSZ-2.1.3-24', 'headcount', true, true, 3, NULL, NULL, 'legalább 3 fő',
   NULL, NULL,
   'amelyek, éves átlagos statisztikai állományi létszáma a támogatási kérelmek benyújtását megelőző lezárt, teljes, üzleti évben minimum 3 fő volt;', 6),
  ('GINOP_PLUSZ-2.1.3-24', 'closed_years', true, true, 1, NULL, NULL, 'legalább 1 teljes év',
   NULL, NULL,
   'rendelkeznek legalább egy lezárt (beszámoló alátámasztott), teljes (365 napot jelentő) üzleti évvel (az előtársaságként való működés időszaka ebbe nem számít bele)', 6),
  ('GINOP_PLUSZ-2.1.3-24', 'location', true, true, NULL, NULL, ARRAY['Budapest'], 'csak Budapesten kívül',
   'A felhívás „kevésbé fejlett régiót” ír, és nem sorolja fel őket. A GINOP Plusz testvérfelhívások lábjegyzete szerint ezek Magyarország Budapesten kívüli régiói.', NULL,
   'A fejlesztés megvalósulásának helyszíne a felhívás 4. és 5. értékelési szakaszában kizárólag Magyarország kevésbé fejlett régióiban lehet.', 43),
  ('GINOP_PLUSZ-2.1.3-24', 'size', true, true, NULL, ARRAY['micro', 'small'], NULL, 'mikro- vagy kisvállalkozás',
   NULL, NULL,
   'A 651/2014/EU rendelet 1. sz. melléklete szerinti mikro-, és kisvállalkozások', 6),
  ('GINOP_PLUSZ-1.4.3-24', 'headcount', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A Kölcsönt olyan vállalkozások igényelhetik, amelyek – akár külföldön lévő – Kapcsolt- és Partnervállalkozásaival összevont (konszolidált) éves beszámolója, annak hiányában a vállalkozás, valamint Kapcsolt- és Partnervállalkozásai beszámolói és nyilvántartásai alapján mikro, kis vagy középvállalkozásnak minősülnek', 7),
  ('GINOP_PLUSZ-1.4.3-24', 'closed_years', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A Hitelprogram „A” beruházási hitelcélja keretében kezdő3 vállalkozások által igényelhető kölcsön maximum 50 millió forint lehet.', 4),
  ('GINOP_PLUSZ-1.4.3-24', 'location', true, true, NULL, NULL, ARRAY['Budapest'], 'csak Budapesten kívül',
   NULL, NULL,
   'A Végső Kedvezményezett Magyarországon, Budapesten kívül, bejegyzett székhelye, telephelye vagy fióktelepe.', 7),
  ('GINOP_PLUSZ-1.4.3-24', 'size', true, true, NULL, ARRAY['micro', 'small', 'medium'], NULL, 'mikro-, kis- vagy középvállalkozás',
   NULL, NULL,
   'azonban finanszírozási forrásokhoz nem, vagy nem megfelelő mértékében hozzájutó mikro-, kis- és középvállalkozások.', 7),
  ('GINOP_PLUSZ-1.4.4-24', 'headcount', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A Kölcsönt olyan vállalkozások igényelhetik, amelyek – akár külföldön lévő – Kapcsolt- és Partnervállalkozásaival összevont (konszolidált) éves beszámolója, annak hiányában a vállalkozás, valamint Kapcsolt- és Partnervállalkozásai beszámolói és nyilvántartásai alapján mikro, kis vagy középvállalkozásnak minősülnek', 4),
  ('GINOP_PLUSZ-1.4.4-24', 'closed_years', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A hitelprogramban kezdő2 vállalkozások által igényelhető kölcsön maximum 50 millió Forint lehet.', 1),
  ('GINOP_PLUSZ-1.4.4-24', 'location', true, true, NULL, ARRAY['Budapest'], NULL, 'csak Budapest',
   NULL, NULL,
   'A Végső Kedvezményezett Budapesten bejegyzett székhelye, telephelye vagy fióktelepe.', 4),
  ('GINOP_PLUSZ-1.4.4-24', 'size', true, true, NULL, ARRAY['micro', 'small', 'medium'], NULL, 'mikro-, kis- vagy középvállalkozás',
   NULL, NULL,
   'azonban finanszírozási forrásokhoz nem, vagy nem megfelelő mértékében hozzájutó mikro-, kis- és középvállalkozások.', 4),
  ('GINOP_PLUSZ-1.4.5-25', 'headcount', true, true, 5, NULL, NULL, 'legalább 5 fő',
   NULL, NULL,
   'melyek legalább 5 főt foglalkoztatnak6, és amelyek legalább három teljes, lezárt üzleti évvel rendelkeznek.', 4),
  ('GINOP_PLUSZ-1.4.5-25', 'closed_years', true, true, 3, NULL, NULL, 'legalább 3 teljes év',
   NULL, NULL,
   'melyek legalább 5 főt foglalkoztatnak6, és amelyek legalább három teljes, lezárt üzleti évvel rendelkeznek.', 4),
  ('GINOP_PLUSZ-1.4.5-25', 'location', true, true, NULL, NULL, ARRAY['Budapest'], 'csak Budapesten kívül',
   NULL, NULL,
   'A Kölcsönigénylő Magyarországon, Budapesten kívül bejegyzett székhelye, telephelye vagy fióktelepe.', 5),
  ('GINOP_PLUSZ-1.4.5-25', 'size', true, true, NULL, ARRAY['micro', 'small', 'medium'], NULL, 'mikro-, kis- vagy középvállalkozás',
   NULL, NULL,
   'mikro-, kis- vagy középvállalkozásnak minősülnek a Bizottság 651/2014/EU rendelet I. melléklete alapján.', 4),
  ('DIMOP_PLUSZ-1.2.3/A-24', 'headcount', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A Kölcsönt olyan vállalkozások igényelhetik, amelyek – akár külföldön lévő – Kapcsolt- és Partnervállalkozásaival összevont (konszolidált) éves beszámolója, annak hiányában a vállalkozás, valamint Kapcsolt- és Partnervállalkozásai beszámolói és nyilvántartásai alapján mikro-, kis- és középvállalkozásnak minősülnek', 4),
  ('DIMOP_PLUSZ-1.2.3/A-24', 'closed_years', true, true, 1, NULL, NULL, 'legalább 1 teljes év',
   NULL, NULL,
   'rendelkeznek legalább egy lezárt (beszámolóval alátámasztott), teljes (365 napot jelentő) üzleti évvel, az előtársaságként való működés időszaka ebbe nem számít bele,', 4),
  ('DIMOP_PLUSZ-1.2.3/A-24', 'location', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A Végső Kedvezményezett Magyarországon (a keretösszegnél meghatározott forrásmegosztással összhangban) bejegyzett székhelye, telephelye vagy fióktelepe.', 5),
  ('DIMOP_PLUSZ-1.2.3/A-24', 'size', true, true, NULL, ARRAY['micro', 'small', 'medium'], NULL, 'mikro-, kis- vagy középvállalkozás',
   NULL, NULL,
   'kis- és középvállalkozásnak minősülnek, majd 2025.02.01-től mikrovállalkozások is,', 4),
  ('DIMOP_PLUSZ-1.2.3/B-24', 'headcount', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A Kölcsönt olyan vállalkozások igényelhetik, amelyek – akár külföldön lévő – Kapcsolt- és Partnervállalkozásaival összevont (konszolidált) éves beszámolója, annak hiányában a vállalkozás, valamint Kapcsolt- és Partnervállalkozásai beszámolói és nyilvántartásai alapján középvállalkozásnak és kisvállalkozásnak minősülnek', 4),
  ('DIMOP_PLUSZ-1.2.3/B-24', 'closed_years', true, true, 2, NULL, NULL, 'legalább 2 teljes év',
   NULL, NULL,
   'rendelkeznek legalább két lezárt (beszámolóval alátámasztott), teljes (365 napot jelentő) üzleti évvel, az előtársaságként való működés időszaka ebbe nem számít bele,', 4),
  ('DIMOP_PLUSZ-1.2.3/B-24', 'location', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A Végső Kedvezményezett Magyarországon (a keretösszegnél meghatározott forrásmegosztással összhangban) bejegyzett székhelye, telephelye vagy fióktelepe.', 4),
  ('DIMOP_PLUSZ-1.2.3/B-24', 'size', true, true, NULL, ARRAY['small', 'medium'], NULL, 'kis- vagy középvállalkozás',
   NULL, NULL,
   'középvállalkozások, majd a 2025. február 1-től kisvállalkozások is,', 4),
  ('KEHOP_PLUSZ-4.1.6-25', 'headcount', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'mikro-, kis és középvállalkozások, valamint víziközmű szolgáltató vállalkozások, melyek rendelkeznek legalább egy teljes lezárt üzleti évvel.', 6),
  ('KEHOP_PLUSZ-4.1.6-25', 'closed_years', true, true, 1, NULL, NULL, 'legalább 1 teljes év',
   NULL, NULL,
   'melyek rendelkeznek legalább egy teljes lezárt üzleti évvel.', 6),
  ('KEHOP_PLUSZ-4.1.6-25', 'location', true, true, NULL, NULL, ARRAY['Budapest'], 'csak Budapesten kívül',
   NULL, NULL,
   'Azok a Projektek támogathatók, amelyek megvalósítására, azaz a Kölcsön felhasználására Magyarország területén, Budapesten kívül kerül sor.', 6),
  ('KEHOP_PLUSZ-4.1.6-25', 'size', true, true, NULL, ARRAY['micro', 'small', 'medium'], '{}', 'mikro-, kis- vagy középvállalkozás, vagy víziközmű-szolgáltató',
   NULL, 'hogy a cég víziközmű-szolgáltató-e',
   'mikro-, kis és középvállalkozások, valamint víziközmű szolgáltató vállalkozások, melyek rendelkeznek legalább egy teljes lezárt üzleti évvel.', 6),
  ('KEHOP_PLUSZ-5.1.0-26', 'headcount', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'mikro-, kis- és középvállalkozások, amelyek legalább 1 teljes lezárt üzleti évvel (beszámolóval alátámasztottan) rendelkeznek (melybe az előtársaságként való működés időszaka nem számít bele).', 9),
  ('KEHOP_PLUSZ-5.1.0-26', 'closed_years', true, true, 1, NULL, NULL, 'legalább 1 teljes év',
   NULL, NULL,
   'mikro-, kis- és középvállalkozások, amelyek legalább 1 teljes lezárt üzleti évvel (beszámolóval alátámasztottan) rendelkeznek (melybe az előtársaságként való működés időszaka nem számít bele).', 9),
  ('KEHOP_PLUSZ-5.1.0-26', 'location', true, true, NULL, ARRAY['Baranya', 'Borsod-Abaúj-Zemplén', 'Heves'], NULL, 'csak Baranya, Borsod-Abaúj-Zemplén vagy Heves',
   NULL, NULL,
   'A Projekt megvalósítás helyének (helyeinek) Baranya, Borsod-Abaúj-Zemplén, vagy Heves megye területén kell lennie.', 9),
  ('KEHOP_PLUSZ-5.1.0-26', 'size', true, true, NULL, ARRAY['micro', 'small', 'medium'], NULL, 'mikro-, kis- vagy középvállalkozás',
   NULL, NULL,
   'mikro-, kis- és középvállalkozások, amelyek legalább 1 teljes lezárt üzleti évvel (beszámolóval alátámasztottan) rendelkeznek (melybe az előtársaságként való működés időszaka nem számít bele).', 9),
  ('2025-1.1.1-BAY_VOUCHER', 'revenue', true, true, 66666667, NULL, NULL, 'legalább 66 666 667 Ft',
   'Számított küszöb: legalább 50 M Ft támogatás, legfeljebb 75%-os arány, és a projekt költsége nem lehet több az éves árbevételnél. Nagyobb projekthez arányosan több árbevétel kell.', NULL,
   'A vállalkozás jelen projektjének összköltsége nem haladhatja meg 2025. évi teljes (365 nap) üzleti évre vonatkozó, közzétett éves beszámolója szerinti nettó árbevételének összegét.', 8),
  ('GINOP_PLUSZ-2.1.3-24', 'revenue', true, true, 42857143, NULL, NULL, 'legalább 42 857 143 Ft',
   'Számított küszöb: legalább 30 M Ft támogatás, legfeljebb 70%-os arány, és a projekt költsége nem lehet több az éves árbevételnél. Nagyobb projekthez arányosan több árbevétel kell.', NULL,
   'amely vállalkozásnak a projekt összköltsége az 1.-3. értékelési szakaszok esetében meghaladja a támogatási kérelem benyújtását megelőző (közgyűlés, taggyűlés, illetve a tulajdonosok által jóváhagyott) lezárt, teljes üzleti év éves beszámoló szerinti árbevételének 50 %-át, a 4.-5. értékelési szakaszok esetében meghaladja a támogatási kérelem benyújtását megelőző (közgyűlés, taggyűlés, illetve a tulajdonosok által jóváhagyott) lezárt, teljes üzleti év éves beszámoló szerinti árbevételének 100%-át;', 7),
  ('GINOP_PLUSZ-1.4.3-24', 'revenue', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A jelen hitelcélra igényelhető kölcsönösszegek együttesen, ügyfelenként nem haladhatják meg az igénylő kölcsönkérelmének bírálatát megelőző lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 4),
  ('GINOP_PLUSZ-1.4.4-24', 'revenue', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A jelen hitelcélra igényelhető kölcsönösszegek együttesen, ügyfelenként nem haladhatják meg az igénylő kölcsönkérelmének bírálatát megelőző lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 1),
  ('GINOP_PLUSZ-1.4.5-25', 'revenue', true, true, 100000000, NULL, NULL, 'legalább 100 000 000 Ft',
   NULL, NULL,
   'amelynek értékesítés nettó árbevétele a kölcsönkérelem bírálatát megelőző lezárt, teljes üzleti évben legalább 100 millió forint volt,', 4),
  ('DIMOP_PLUSZ-1.2.3/A-24', 'revenue', true, true, 3000000, NULL, NULL, 'legalább 3 000 000 Ft',
   'Számított küszöb: a finanszírozás legalább 3 M Ft, és nem lehet több az éves árbevételnél.', NULL,
   'valamint a finanszírozási összeg nem haladhatja meg az igénylő cég kérelem bírálatának időpontját megelőző teljes lezárt üzleti év árbevételét.', 2),
  ('DIMOP_PLUSZ-1.2.3/B-24', 'revenue', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'Az igényelhető kölcsönösszeg nem haladhatja meg a kölcsönkérelem bírálatának időpontját megelőző teljes lezárt üzleti év üzemi eredményének tizenötszörösét.', 2),
  ('KEHOP_PLUSZ-4.1.6-25', 'revenue', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'Az igényelhető Kölcsönösszeg nem haladhatja meg a Kölcsönkérelem bírálatát megelőző lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 3),
  ('KEHOP_PLUSZ-5.1.0-26', 'revenue', true, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A Hitelprogram keretében mindösszesen igényelhető Finanszírozási összeg nem haladhatja meg a Kölcsönkérelem bírálatát megelőző teljes lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 5),
  ('2025-1.1.1-BAY_VOUCHER', 'legal_form', true, true, NULL, ARRAY['company'], ARRAY['sole_company', 'sole_trader', 'nonprofit_company'], 'gazdasági társaság',
   NULL, 'a pontos gazdálkodási forma',
   'Jogi személyiségű- és jogi személyiség nélküli vállalkozások, amelyek • KKV-nak minősülnek, valamint 113, 114, 116, 117 vagy 141 GFO kóddal rendelkeznek,', 7),
  ('GINOP_PLUSZ-2.1.3-24', 'legal_form', true, true, NULL, ARRAY['company'], ARRAY['sole_company', 'sole_trader', 'nonprofit_company'], 'gazdasági társaság',
   NULL, 'a pontos gazdálkodási forma',
   '3. Gazdálkodási formakód szerint támogatási kérelmet nyújthatnak be: • 113 Korlátolt felelősségű társaság • 114 Részvénytársaság • 116 Közkereseti társaság • 117 Betéti társaság 1.2. Ki nem nyújthat be támogatási kérelmet?', 6),
  ('GINOP_PLUSZ-1.4.3-24', 'legal_form', true, true, NULL, ARRAY['company', 'sole_company', 'sole_trader', 'nonprofit_company'], '{}', 'gazdasági társaság, egyéni cég, egyéni vállalkozó vagy nonprofit társaság',
   NULL, 'a pontos gazdálkodási forma',
   '• 231 Egyéni vállalkozó', 7),
  ('GINOP_PLUSZ-1.4.4-24', 'legal_form', true, true, NULL, ARRAY['company', 'sole_company', 'sole_trader', 'nonprofit_company'], '{}', 'gazdasági társaság, egyéni cég, egyéni vállalkozó vagy nonprofit társaság',
   NULL, 'a pontos gazdálkodási forma',
   '• 231 Egyéni vállalkozó', 4),
  ('GINOP_PLUSZ-1.4.5-25', 'legal_form', true, true, NULL, ARRAY['company', 'sole_company'], ARRAY['sole_trader', 'nonprofit_company'], 'gazdasági társaság vagy egyéni cég',
   NULL, 'a pontos gazdálkodási forma',
   'Gazdálkodási formakód szerint: • 113 Korlátolt felelősségű társaság • 114 Részvénytársaság • 116 Közkereseti társaság • 117 Betéti társaság • 121 Szociális szövetkezet • 129 Egyéb szövetkezet • 141 Európai részvénytársaság (SE) • 142 Európai szövetkezet (SCE) • 226 Külföldi vállalkozás magyarországi fióktelepe • 228 Egyéni cég További feltételek', 4),
  ('DIMOP_PLUSZ-1.2.3/A-24', 'legal_form', true, true, NULL, ARRAY['company', 'sole_company', 'sole_trader'], ARRAY['nonprofit_company'], 'gazdasági társaság, egyéni cég vagy egyéni vállalkozó',
   NULL, 'a pontos gazdálkodási forma',
   '• 231 Egyéni vállalkozó', 4),
  ('DIMOP_PLUSZ-1.2.3/B-24', 'legal_form', true, true, NULL, ARRAY['company'], ARRAY['sole_company', 'sole_trader', 'nonprofit_company'], 'gazdasági társaság',
   NULL, 'a pontos gazdálkodási forma',
   'Gazdálkodási formakód szerint: • 113 Korlátolt felelősségű társaság • 114 Részvénytársaság • 116 Közkereseti társaság • 117 Betéti társaság • 141 Európai részvénytársaság (SE) • 226 Külföldi vállalkozás magyarországi fióktelepe A Hitelprogramban konzorciumok nem igényelhetnek támogatást.', 4),
  ('KEHOP_PLUSZ-4.1.6-25', 'legal_form', true, true, NULL, ARRAY['company', 'sole_company', 'sole_trader', 'nonprofit_company'], '{}', 'gazdasági társaság, egyéni cég, egyéni vállalkozó vagy nonprofit társaság',
   NULL, 'a pontos gazdálkodási forma',
   '231 egyéni vállalkozó és 228 egyéni cég', 6),
  ('KEHOP_PLUSZ-5.1.0-26', 'legal_form', true, true, NULL, ARRAY['company', 'sole_company', 'sole_trader', 'nonprofit_company'], '{}', 'gazdasági társaság, egyéni cég, egyéni vállalkozó vagy nonprofit társaság',
   NULL, 'a pontos gazdálkodási forma',
   '• 231 Egyéni vállalkozó', 9),
  ('2025-1.1.1-BAY_VOUCHER', 'operating_result', false, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'A vállalkozás jelen projektjének összköltsége nem haladhatja meg 2025. évi teljes (365 nap) üzleti évre vonatkozó, közzétett éves beszámolója szerinti nettó árbevételének összegét.', 8),
  ('GINOP_PLUSZ-2.1.3-24', 'operating_result', false, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'amely vállalkozásnak jelen projektjének az igényelt támogatása meghaladja a támogatási kérelem benyújtását megelőző jóváhagyott (közgyűlés, taggyűlés, illetve a tulajdonosok által jóváhagyott), lezárt, teljes, üzleti év éves beszámoló szerinti saját tőkéjének összegét;', 7),
  ('GINOP_PLUSZ-1.4.3-24', 'operating_result', false, true, 333334, NULL, NULL, 'legalább 333 334 Ft',
   'Számított küszöb: a kérhető összeg legalább 5 M Ft, és legfeljebb az üzemi eredmény 15-szöröse lehet. Nagyobb összeghez arányosan nagyobb eredmény kell.', NULL,
   'A jelen hitelcélra igényelhető kölcsönösszegek együttesen, ügyfelenként nem haladhatják meg az igénylő kölcsönkérelmének bírálatát megelőző lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 4),
  ('GINOP_PLUSZ-1.4.4-24', 'operating_result', false, true, 333334, NULL, NULL, 'legalább 333 334 Ft',
   'Számított küszöb: a kérhető összeg legalább 5 M Ft, és legfeljebb az üzemi eredmény 15-szöröse lehet. Nagyobb összeghez arányosan nagyobb eredmény kell.', NULL,
   'A jelen hitelcélra igényelhető kölcsönösszegek együttesen, ügyfelenként nem haladhatják meg az igénylő kölcsönkérelmének bírálatát megelőző lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 1),
  ('GINOP_PLUSZ-1.4.5-25', 'operating_result', false, true, 10000000, NULL, NULL, 'legalább 10 000 000 Ft',
   'Számított küszöb: a kérhető összeg legalább 150 M Ft, és legfeljebb az üzemi eredmény 15-szöröse lehet. Nagyobb összeghez arányosan nagyobb eredmény kell.', NULL,
   'A jelen hitelcélra igényelhető finanszírozási összegek együttesen nem haladhatják meg az igénylő kölcsönkérelmének bírálatát megelőző lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 1),
  ('DIMOP_PLUSZ-1.2.3/A-24', 'operating_result', false, true, 300000, NULL, NULL, 'legalább 300 000 Ft',
   'Számított küszöb: a kérhető összeg legalább 3 M Ft, és legfeljebb az üzemi eredmény 10-szerese lehet. Nagyobb összeghez arányosan nagyobb eredmény kell.', NULL,
   'Az igényelhető finanszírozási összeg nem haladhatja meg a kérelem bírálatának időpontját megelőző teljes lezárt üzleti év üzemi eredményének tízszeresét,', 2),
  ('DIMOP_PLUSZ-1.2.3/B-24', 'operating_result', false, true, 1333334, NULL, NULL, 'legalább 1 333 334 Ft',
   'Számított küszöb: a kérhető összeg legalább 20 M Ft, és legfeljebb az üzemi eredmény 15-szöröse lehet. Nagyobb összeghez arányosan nagyobb eredmény kell.', NULL,
   'Az igényelhető kölcsönösszeg nem haladhatja meg a kölcsönkérelem bírálatának időpontját megelőző teljes lezárt üzleti év üzemi eredményének tizenötszörösét.', 2),
  ('KEHOP_PLUSZ-4.1.6-25', 'operating_result', false, true, 666667, NULL, NULL, 'legalább 666 667 Ft',
   'Számított küszöb: a kérhető összeg legalább 10 M Ft, és legfeljebb az üzemi eredmény 15-szöröse lehet. Nagyobb összeghez arányosan nagyobb eredmény kell.', NULL,
   'Az igényelhető Kölcsönösszeg nem haladhatja meg a Kölcsönkérelem bírálatát megelőző lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 3),
  ('KEHOP_PLUSZ-5.1.0-26', 'operating_result', false, true, 333334, NULL, NULL, 'legalább 333 334 Ft',
   'Számított küszöb: a kérhető összeg legalább 5 M Ft, és legfeljebb az üzemi eredmény 15-szöröse lehet. Nagyobb összeghez arányosan nagyobb eredmény kell.', NULL,
   'A Hitelprogram keretében mindösszesen igényelhető Finanszírozási összeg nem haladhatja meg a Kölcsönkérelem bírálatát megelőző teljes lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 5),
  ('2025-1.1.1-BAY_VOUCHER', 'equity', false, true, 0, NULL, NULL, 'nem lehet negatív',
   NULL, NULL,
   'A vállalkozásnak a 2025. évi teljes (365 nap) üzleti évre vonatkozó, közzétett éves beszámolója szerinti saját tőkéje nem lehet negatív.', 7),
  ('GINOP_PLUSZ-2.1.3-24', 'equity', false, true, 30000000, NULL, NULL, 'legalább 30 000 000 Ft',
   'Számított küszöb: legalább 30 M Ft támogatás, és a támogatás nem lehet több a saját tőkénél.', NULL,
   'amely vállalkozásnak jelen projektjének az igényelt támogatása meghaladja a támogatási kérelem benyújtását megelőző jóváhagyott (közgyűlés, taggyűlés, illetve a tulajdonosok által jóváhagyott), lezárt, teljes, üzleti év éves beszámoló szerinti saját tőkéjének összegét;', 7),
  ('GINOP_PLUSZ-1.4.3-24', 'equity', false, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'b) nehéz helyzetben lévő vállalkozás16 részére,', 16),
  ('GINOP_PLUSZ-1.4.4-24', 'equity', false, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'b) nehéz helyzetben lévő vállalkozás részére,', 13),
  ('GINOP_PLUSZ-1.4.5-25', 'equity', false, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'amely az uniós állami támogatási szabályok szerint nehéz helyzetben lévő vállalkozás;', 17),
  ('DIMOP_PLUSZ-1.2.3/A-24', 'equity', false, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   '(4a) bekezdése szerint nehéz helyzetben lévő vállalkozás;', 14),
  ('DIMOP_PLUSZ-1.2.3/B-24', 'equity', false, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'szerinti nehéz helyzetben lévő vállalkozás,', 12),
  ('KEHOP_PLUSZ-4.1.6-25', 'equity', false, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   '2. nehéz helyzetben lévő vállalkozás részére,', 14),
  ('KEHOP_PLUSZ-5.1.0-26', 'equity', false, false, NULL, NULL, NULL, NULL,
   NULL, NULL,
   'amely az uniós állami támogatási szabályok szerint nehéz helyzetben lévő vállalkozás;', 27)
ON CONFLICT (call_code, condition) DO UPDATE SET applies = EXCLUDED.applies, min_value = EXCLUDED.min_value,
  accepted = EXCLUDED.accepted, refused = EXCLUDED.refused, requirement = EXCLUDED.requirement, derived_note = EXCLUDED.derived_note,
  undecided_note = EXCLUDED.undecided_note, quote = EXCLUDED.quote, quote_page = EXCLUDED.quote_page;

INSERT INTO public.grant_call_checks (call_code, position, sentence, condition, quote, quote_page)
VALUES
  ('2025-1.1.1-BAY_VOUCHER', 1, 'A cég 2025. évi saját tőkéje nem lehet negatív.', 'equity',
   'saját tőkéje nem lehet negatív.', 7),
  ('2025-1.1.1-BAY_VOUCHER', 2, 'A támogatást nem pénzben kapod meg: a Bay Kutatóközpont végzi el a fejlesztést a cégednek.', NULL,
   'A kedvezményezettek pénzügyi támogatásban nem részesülnek.', 13),
  ('2025-1.1.1-BAY_VOUCHER', 3, 'A költség legalább 25%-át és ennek áfáját a kezdés előtt, egy összegben be kell fizetned.', NULL,
   'amennyiben az 5.1-es fejezetben feltüntetett minimum 25%-os önerő, valamint az önerőre eső áfa összege egy összegben befizetésre kerül a Bay Kutatóközpont számára.', 14),
  ('2025-1.1.1-BAY_VOUCHER', 4, 'Csak újdonságra jár: új terméket, prototípust, technológiát vagy szolgáltatást kell fejleszteni.', NULL,
   'a) tudományos és/vagy műszaki újdonságtartalommal rendelkező új termék', 6),
  ('GINOP_PLUSZ-2.1.3-24', 1, 'A kért támogatás nem lehet több a cég saját tőkéjénél, ezért legalább 30 millió Ft saját tőke kell.', 'equity',
   'amely vállalkozásnak jelen projektjének az igényelt támogatása meghaladja a támogatási kérelem benyújtását megelőző jóváhagyott', 7),
  ('GINOP_PLUSZ-2.1.3-24', 2, 'A fejlesztés helyszínét legalább 60 nappal a beadás előtt be kell jegyeztetni, és csak egy helyszínt adhatsz meg.', NULL,
   'A megvalósítási helyszínnek 60 nappal a támogatási kérelem beadását megelőzően kell bejegyzésre kerülnie.', 43),
  ('GINOP_PLUSZ-2.1.3-24', 3, 'A cég működésének megújítására jár, új termék fejlesztésére nem.', NULL,
   'amelynek fejlesztési igénye termék innovációra vagy a felhívás 8. sz. mellékletében foglalt egyéb nem támogatható tevékenységre irányul;', 7),
  ('GINOP_PLUSZ-2.1.3-24', 4, 'Ne kezdd el a beadás előtt: a már megkezdett projektre nem kérhetsz támogatást.', NULL,
   'Támogatás a támogatási kérelem benyújtását megelőzően megkezdett projekthez nem igényelhető.', 37),
  ('GINOP_PLUSZ-1.4.3-24', 1, 'A hitel legfeljebb az utolsó lezárt év üzemi eredményének 15-szöröse: a legkisebbhez is legalább 333 334 Ft eredmény kell.', 'operating_result',
   'A jelen hitelcélra igényelhető kölcsönösszegek együttesen, ügyfelenként nem haladhatják meg az igénylő kölcsönkérelmének bírálatát megelőző lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 4),
  ('GINOP_PLUSZ-1.4.3-24', 2, 'A költségek legalább 10%-át, egyes tételeknél 25%-át saját pénzből kell állnod.', NULL,
   'Saját forrás minimálisan elvárt mértéke a Projekt elszámolható költségének legalább 10%-a, regionális beruházási támogatással érintett költségtételek vonatkozásában az elszámolható költségek legalább 25%-a,', 5),
  ('GINOP_PLUSZ-1.4.3-24', 3, 'A fejlesztés helyszínének a beadáskor már szerepelnie kell a cégkivonatban.', NULL,
   'A megvalósítási helynek a kölcsönkérelem benyújtásakor már bejegyzettnek kell lenni a cégkivonatba,', 7),
  ('GINOP_PLUSZ-1.4.3-24', 4, 'Ha az árbevétel legalább 40%-a mezőgazdaságból jön, a cég nem kaphat hitelt.', NULL,
   'legalább 40%-a mezőgazdasági tevékenységből származik - projektje finanszírozására,', 17),
  ('GINOP_PLUSZ-1.4.4-24', 1, 'A hitel legfeljebb az utolsó lezárt év üzemi eredményének 15-szöröse: a legkisebbhez is legalább 333 334 Ft eredmény kell.', 'operating_result',
   'A jelen hitelcélra igényelhető kölcsönösszegek együttesen, ügyfelenként nem haladhatják meg az igénylő kölcsönkérelmének bírálatát megelőző lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 1),
  ('GINOP_PLUSZ-1.4.4-24', 2, 'A költségek legalább 10%-át saját pénzből kell állnod.', NULL,
   'A Saját Forrás3 minimálisan elvárt mértéke a Projekt elszámolható költségének legalább 10%-a,', 2),
  ('GINOP_PLUSZ-1.4.4-24', 3, 'A fejlesztés budapesti helyszínének a beadáskor már szerepelnie kell a cégkivonatban.', NULL,
   'A megvalósítási helyszínnek a kölcsönkérelem benyújtásakor már bejegyzettnek kell lenni a cégkivonatba,', 4),
  ('GINOP_PLUSZ-1.4.4-24', 4, 'Ha az árbevétel legalább 40%-a mezőgazdaságból jön, a cég nem kaphat hitelt.', NULL,
   'legalább 40%-a mezőgazdasági tevékenységből származik - projektje finanszírozására,', 15),
  ('GINOP_PLUSZ-1.4.5-25', 1, 'Az összeg legfeljebb az utolsó lezárt év üzemi eredményének 15-szöröse: a legkisebbhez is legalább 10 millió Ft eredmény kell.', 'operating_result',
   'A jelen hitelcélra igényelhető finanszírozási összegek együttesen nem haladhatják meg az igénylő kölcsönkérelmének bírálatát megelőző lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 1),
  ('GINOP_PLUSZ-1.4.5-25', 2, 'A cégnek beszállítónak, exportálónak vagy igazoltan növekvőnek kell lennie.', NULL,
   'amely beszállító vagy növekedési potenciállal rendelkező (és) vagy exportáló vállalkozás,', 4),
  ('GINOP_PLUSZ-1.4.5-25', 3, 'Regisztrálnod kell a nemzetibajnokok.hu oldalon, az igazolás a szerződéshez kell.', NULL,
   'és az erről szóló igazolás a szerződéskötés feltételeként benyújtásra került,', 4),
  ('GINOP_PLUSZ-1.4.5-25', 4, 'A költségek legalább 10%-át, egyes tételeknél 25%-át saját pénzből kell állnod.', NULL,
   'A minden állami forrástól mentes Saját Forrás minimálisan elvárt mértéke a Projekt elszámolható költségének legalább 10%-a, regionális beruházási támogatással érintett költségtételek vonatkozásában az elszámolható költségek legalább 25%-a,', 2),
  ('DIMOP_PLUSZ-1.2.3/A-24', 1, 'Az összeg legfeljebb az utolsó lezárt év üzemi eredményének 10-szerese: a legkisebbhez is legalább 300 000 Ft eredmény kell.', 'operating_result',
   'Az igényelhető finanszírozási összeg nem haladhatja meg a kérelem bírálatának időpontját megelőző teljes lezárt üzleti év üzemi eredményének tízszeresét,', 2),
  ('DIMOP_PLUSZ-1.2.3/A-24', 2, 'Digitális felmérést kell kitöltened, és csak nagyon alacsony vagy alacsony eredménnyel pályázhatsz.', NULL,
   'alapján nagyon alacsony vagy alacsony digitális intenzitással rendelkeznek.', 4),
  ('DIMOP_PLUSZ-1.2.3/A-24', 3, 'A fejlesztés helyszínének legalább egy éve bejegyzettnek kell lennie.', NULL,
   'a megvalósítási helyszín tekintetében legalább egy éve bejegyzett székhellyel, telephellyel vagy fiókteleppel rendelkeznek,', 4),
  ('DIMOP_PLUSZ-1.2.3/A-24', 4, 'Ha ebből a programból vagy a B változatából már kaptál támogatást, újra nem kaphatsz.', NULL,
   'program keretében támogatásban nem részesült.', 4),
  ('DIMOP_PLUSZ-1.2.3/B-24', 1, 'A hitel legfeljebb az utolsó lezárt év üzemi eredményének 15-szöröse: a legkisebbhez is legalább 1 333 334 Ft eredmény kell.', 'operating_result',
   'Az igényelhető kölcsönösszeg nem haladhatja meg a kölcsönkérelem bírálatának időpontját megelőző teljes lezárt üzleti év üzemi eredményének tizenötszörösét.', 2),
  ('DIMOP_PLUSZ-1.2.3/B-24', 2, 'Digitális felmérést kell kitöltened, és legalább alapszintet kell elérned.', NULL,
   'alapján legalább alapszintű digitális intenzitással rendelkeznek.', 4),
  ('DIMOP_PLUSZ-1.2.3/B-24', 3, 'A fejlesztés helyszínének legalább egy éve bejegyzettnek kell lennie.', NULL,
   'a megvalósítási helyszín tekintetében legalább egy éve bejegyzett székhellyel, telephellyel vagy fiókteleppel rendelkeznek,', 4),
  ('DIMOP_PLUSZ-1.2.3/B-24', 4, 'Ha ebből a programból vagy az A változatából már kaptál támogatást, újra nem kaphatsz.', NULL,
   'program keretében támogatásban nem részesült', 4),
  ('KEHOP_PLUSZ-4.1.6-25', 1, 'A hitel legfeljebb az utolsó lezárt év üzemi eredményének 15-szöröse: a legkisebbhez is legalább 666 667 Ft eredmény kell.', 'operating_result',
   'Az igényelhető Kölcsönösszeg nem haladhatja meg a Kölcsönkérelem bírálatát megelőző lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 3),
  ('KEHOP_PLUSZ-4.1.6-25', 2, 'A fejlesztéssel legalább 30% energiát kell megtakarítanod, ezt szakértőnek kell igazolnia.', NULL,
   'A Végső Kedvezményezetteknek legalább 30%-os primerenergia-megtakarítást kell elérniük,', 8),
  ('KEHOP_PLUSZ-4.1.6-25', 3, 'Gáz-, szén- vagy vegyes tüzelésű berendezés vételére és felújítására nem jár.', NULL,
   'fosszilis energiahordozó alapú (vegyes-, szén-, vagy gáztüzelésű) tüzelőberendezések, fűtési/hűtési rendszerek,', 7),
  ('KEHOP_PLUSZ-4.1.6-25', 4, 'A költségek legalább 10%-át saját pénzből kell állnod.', NULL,
   'A Saját Forrás elvárt mértéke a Projekt elszámolható költségének minimum 10%-a.', 4),
  ('KEHOP_PLUSZ-5.1.0-26', 1, 'Az összeg legfeljebb az utolsó lezárt év üzemi eredményének 15-szöröse: a legkisebbhez is legalább 333 334 Ft eredmény kell.', 'operating_result',
   'A Hitelprogram keretében mindösszesen igényelhető Finanszírozási összeg nem haladhatja meg a Kölcsönkérelem bírálatát megelőző teljes lezárt pénzügyi év üzemi eredményének tizenötszörösét.', 5),
  ('KEHOP_PLUSZ-5.1.0-26', 2, 'Két célra kérhető: az egyiknél legalább 30% energiát kell megtakarítani, a másiknál meg kell tartani a munkahelyeket.', NULL,
   'követelmény a meglévő munkahelyek számának megtartása.', 5),
  ('KEHOP_PLUSZ-5.1.0-26', 3, 'Gázzal, olajjal vagy szénnel működő berendezés vételére nem jár.', NULL,
   'fosszilis energiahordozót felhasználó eszköz/berendezés, valamint ahhoz kapcsolódó rendszer nem támogatható.', 10),
  ('KEHOP_PLUSZ-5.1.0-26', 4, 'A költségek legalább 10%-át saját pénzből kell állnod.', NULL,
   'A minden állami forrástól mentes Saját Forrás minimálisan elvárt mértéke a Projekt elszámolható költségének legalább 10%-a,', 7)
ON CONFLICT (call_code, position) DO UPDATE SET sentence = EXCLUDED.sentence, condition = EXCLUDED.condition,
  quote = EXCLUDED.quote, quote_page = EXCLUDED.quote_page;
