-- Add expense categories. Existing rows default to Cashier and can be reassigned manually afterward.
alter table public.expenses
  add column if not exists category text not null default 'Cashier';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'expenses_category_check'
      and conrelid = 'public.expenses'::regclass
  ) then
    alter table public.expenses
      add constraint expenses_category_check
      check (category = any (array['HR'::text, 'Manager'::text, 'Cashier'::text]));
  end;
end $$;

create index if not exists idx_expenses_category on public.expenses using btree (category);
