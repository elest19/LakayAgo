-- Track the authenticated creator of expense records.
-- Existing rows keep created_by as null and can be reassigned manually; do not backfill them.

alter table public.expenses
  add column if not exists created_by uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'expenses_created_by_fkey'
      AND conrelid = 'public.expenses'::regclass
  ) THEN
    ALTER TABLE public.expenses
      ADD CONSTRAINT expenses_created_by_fkey
      FOREIGN KEY (created_by) REFERENCES public.users(user_id) ON DELETE SET NULL;
  END IF;
END $$;

create index if not exists idx_expenses_created_by on public.expenses using btree (created_by);

-- Service transactions did not previously link to the user who created them.
-- New service transactions and expense lines can now store that creator.
alter table public.service_transactions
  add column if not exists created_by uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'service_transactions_created_by_fkey'
      AND conrelid = 'public.service_transactions'::regclass
  ) THEN
    ALTER TABLE public.service_transactions
      ADD CONSTRAINT service_transactions_created_by_fkey
      FOREIGN KEY (created_by) REFERENCES public.users(user_id) ON DELETE SET NULL;
  END IF;
END $$;

create index if not exists idx_service_transactions_created_by on public.service_transactions using btree (created_by);

-- service_transaction_expenses is the actual line-item expense table.
-- Track new/updated creator attribution without changing existing rows.
alter table public.service_transaction_expenses
  add column if not exists created_by uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'service_transaction_expenses_created_by_fkey'
      AND conrelid = 'public.service_transaction_expenses'::regclass
  ) THEN
    ALTER TABLE public.service_transaction_expenses
      ADD CONSTRAINT service_transaction_expenses_created_by_fkey
      FOREIGN KEY (created_by) REFERENCES public.users(user_id) ON DELETE SET NULL;
  END IF;
END $$;

create index if not exists idx_service_transaction_expenses_created_by on public.service_transaction_expenses using btree (created_by);
