-- Production cleanup (found 2026-12-04 while checking the live database): two old versions of functions,
-- applied by hand before the migrations, were still there next to the current ones.
--   submit_payment(5 args): no proof photo, old prices (basic/plus only). It already failed (it calls the removed
--     2-argument rate_limit), but it must not exist at all.
--   admin_set_payment_method(4 args): superseded by the 7-argument version the admin panel uses.
-- Safe to run more than once.
drop function if exists public.submit_payment(text, integer, text, text, text);
drop function if exists public.admin_set_payment_method(text, text, text, boolean);
notify pgrst, 'reload schema';
