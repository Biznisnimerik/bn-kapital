-- Ledger control (audit 2026-12-04): a transaction can be reversed only once.
-- The functions already refuse it ('already_reversed'), but two devices syncing at the very same moment
-- could both pass that check; this index makes the rule absolute in the database itself.
-- (run AFTER 20261204160000_social_links.sql; safe to run more than once)
create unique index if not exists tx_one_reversal on public.transactions (reverses_id) where reverses_id is not null;
