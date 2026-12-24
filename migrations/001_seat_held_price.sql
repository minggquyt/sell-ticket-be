-- Pause booking and admin writes until all instances use the new pricing rules.
BEGIN;

ALTER TABLE public.seats ADD COLUMN IF NOT EXISTS held_price numeric;

-- Existing holds were priced directly from seats.price. Never reprice a live hold on rerun.
UPDATE public.seats
SET held_price = price
WHERE status = 'RESERVED' AND held_price IS NULL;

COMMIT;
