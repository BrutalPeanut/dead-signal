-- Applied to Supabase project "dead-signal" (lxrioefrlncjequyjifk).
-- Supply Card (repeatable, $4.99) and three one-time Sector Packs ($1.99).
alter table public.purchases drop constraint if exists purchases_product_check;
alter table public.purchases add constraint purchases_product_check check (product in ('recruit', 'starter', 'supply', 'pass', 'adfree', 'card', 'pack5', 'pack10', 'pack15'));
