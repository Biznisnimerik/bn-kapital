-- Nimewo NatCash platfòm nan (kote biznis yo voye lajan abònman an).
-- Gen baz done ki te gen yon ansyen vèsyon tab la san kolòn "instructions": nou ajoute l si l manke.
alter table public.payment_methods add column if not exists account_number text not null default '';
alter table public.payment_methods add column if not exists account_name   text not null default '';
alter table public.payment_methods add column if not exists instructions   text not null default '';
alter table public.payment_methods add column if not exists active         boolean not null default false;

update public.payment_methods
   set account_number = '213 613',
       account_name   = 'Jean-Baptiste Wigentz',
       instructions   = 'Mèsi pou konfyans nou.',
       active         = true
 where code = 'natcash';

-- verifye
select code, label, account_number, account_name, active, instructions from public.payment_methods order by code;
