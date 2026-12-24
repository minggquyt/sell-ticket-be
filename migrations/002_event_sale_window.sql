-- A missing deadline keeps a legacy event closed until its schedule is confirmed.
-- Never infer the sale deadline from the performance time.
BEGIN;

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS sale_start_time timestamptz,
  ADD COLUMN IF NOT EXISTS sale_end_time timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.events'::regclass AND conname = 'events_sale_window_check'
  ) THEN
    ALTER TABLE public.events ADD CONSTRAINT events_sale_window_check CHECK (
      sale_start_time IS NULL OR (sale_end_time IS NOT NULL AND sale_start_time < sale_end_time)
    );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS seats_reserved_session_idx ON public.seats (reserved_by, event_id)
  WHERE status = 'RESERVED' AND current_order_code IS NULL;

COMMIT;
