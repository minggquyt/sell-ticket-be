-- Enum values confirmed from the original database.
CREATE TYPE public.user_role AS ENUM ('ADMIN', 'CUSTOMER');

CREATE TYPE public.event_type_enum AS ENUM ('SEAT_BASED', 'ZONE_BASED');

CREATE TYPE public.order_status AS ENUM (
  'PAYMENT_PROCESSING',
  'SUCCESS',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED'
);

CREATE TYPE public.seat_status AS ENUM (
  'AVAILABLE',
  'RESERVED',
  'PAYMENT_PROCESSING',
  'SOLD'
);
