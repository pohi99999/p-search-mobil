-- Two submission windows read from the calls' own text on 2027-01-01 (Péter's yes, 2027-01-01).
--   GINOP_PLUSZ-1.1.5-24: the 7th window opens on 2027-01-12; without a row the call looked open already.
--   MAHOP_PLUSZ-2.4.1-26: the call's data sheet, which the daily load reads, says 2029-10-31. In the call text that is
--   the last day to FINISH a project (page 25); applications close on 2027-10-31 (pages 1 and 6).
-- Same form as 20261210170100. Only adds these two rows, no other row and no grant changes.
-- Rollback: DELETE FROM public.grant_windows WHERE (call_code, label) IN
--   (('GINOP_PLUSZ-1.1.5-24', '7. szakasz'), ('MAHOP_PLUSZ-2.4.1-26', 'folyamatos'));

INSERT INTO public.grant_windows
  (call_code, label, opens_at, closes_at, amount_min, amount_max, quote, quote_page, document_url, checked_on)
VALUES
  ('GINOP_PLUSZ-1.1.5-24', '7. szakasz', '2027-01-12 09:00 Europe/Budapest', '2027-01-26 15:00 Europe/Budapest', NULL, NULL,
   '7. benyújtási szakasz: 2027. január 12. 09.00 órától – január 26. 15:00 óráig', 8,
   'https://www.palyazat.gov.hu/api/download/6b052cff07bee1479ee7754b', '2027-01-01'),
  ('MAHOP_PLUSZ-2.4.1-26', 'folyamatos', '2026-12-01 09:00 Europe/Budapest', '2027-10-31 17:59 Europe/Budapest', 7500000, 94400000,
   'A támogatást igénylő támogatási kérelmet 2026. december 1. 09 óra 00 perctől 2027. október 31. 17 óra 59 percig nyújthatja be', 6,
   'https://www.palyazat.gov.hu/api/download/6ae1ec1ce882f637d22eb7a8', '2027-01-01')
ON CONFLICT (call_code, label) DO UPDATE SET
  opens_at = EXCLUDED.opens_at, closes_at = EXCLUDED.closes_at, amount_min = EXCLUDED.amount_min, amount_max = EXCLUDED.amount_max,
  quote = EXCLUDED.quote, quote_page = EXCLUDED.quote_page, document_url = EXCLUDED.document_url, checked_on = EXCLUDED.checked_on;
