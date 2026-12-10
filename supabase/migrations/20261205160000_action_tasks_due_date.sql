-- Due date of an action-plan step (P-Search round 12-09, proposal 3: Péter 20014 via Marveen 10522). The plan times
-- its next steps to the submission deadline, but a step only had it as a "Határidő: ..." line in its description,
-- so the task list could not be sorted by it and nothing could remind about it.
--
-- - action_tasks.due_date: a calendar day (Budapest), null when the step names none. generate-action-plan fills it
--   from the step's "Határidő:" / "Időzítés:" line (due-date.ts); "a beadási határidőig" without a date is the
--   grant's own deadline. The description keeps the original text.
-- - No new grant: the existing table-level grants and RLS on action_tasks cover the new column (the app reads its
--   own tasks, as before).
-- - Existing tasks are not backfilled: they keep null and sort by order_index, as now.
-- - Order: this migration first, then the generate-action-plan deploy. A deploy before it still works: the function
--   retries the insert without due_date on PGRST204 (measured 12-05: the missing column gives 400 PGRST204).
--
-- Idempotent (if not exists).
--
-- Rollback (tested): the plans, the steps and their descriptions stay, only the extracted dates go. The app and the
-- function both work without the column.
--   alter table public.action_tasks drop column if exists due_date;

alter table public.action_tasks add column if not exists due_date date;

comment on column public.action_tasks.due_date is
  'Step due date (Budapest day) from the plan''s "Határidő:" line; null when the step names none. Round 12-09.';
