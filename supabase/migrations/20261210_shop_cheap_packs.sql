-- Applied to Supabase project "dead-signal" (lxrioefrlncjequyjifk).
-- Two $0.99 products: Recruit Pack (once per player) and Supply Crate (repeatable).
alter table public.purchases drop constraint if exists purchases_product_check;
alter table public.purchases add constraint purchases_product_check check (product in ('recruit', 'starter', 'supply', 'pass', 'adfree'));
