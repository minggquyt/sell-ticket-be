-- PostgreSQL schema adapted from the supplied export.
-- Prerequisite: public.user_role, public.event_type_enum,
-- public.order_status and public.seat_status must exist with the original values.
-- Apply once to an empty database; not an upgrade migration.

BEGIN;

CREATE SEQUENCE public.orders_order_code_seq AS bigint;

CREATE SEQUENCE public.system_audit_logs_id_seq AS bigint;

CREATE TABLE public.users (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email character varying NOT NULL UNIQUE,
  full_name character varying NOT NULL,
  password character varying NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  role public.user_role DEFAULT 'CUSTOMER'::user_role,
  avatar text,
  bank_bin character varying CHECK (bank_bin::text ~ '^\d{6}$'::text),
  bank_short_name character varying,
  bank_name character varying,
  bank_logo text,
  bank_account_no character varying CHECK (bank_account_no::text ~ '^[A-Za-z0-9]{6,25}$'::text),
  bank_account_name character varying,
  phone character varying,
  CONSTRAINT users_pkey PRIMARY KEY (id)
);

CREATE TABLE public.categories (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name character varying NOT NULL UNIQUE,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT categories_pkey PRIMARY KEY (id)
);

CREATE TABLE public.cities (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name character varying NOT NULL UNIQUE,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT cities_pkey PRIMARY KEY (id)
);

CREATE TABLE public.events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title character varying NOT NULL,
  description text,
  location character varying,
  start_time timestamp with time zone NOT NULL,
  sale_start_time timestamptz,
  sale_end_time timestamptz,
  created_at timestamp with time zone DEFAULT now(),
  event_type public.event_type_enum DEFAULT 'SEAT_BASED'::event_type_enum,
  thumbnails text[] DEFAULT '{}'::text[],
  category uuid,
  time character varying,
  min_price numeric DEFAULT 0,
  max_price numeric DEFAULT 0,
  image text,
  banner text,
  organizer character varying,
  highlights jsonb,
  rules jsonb,
  city uuid,
  CONSTRAINT events_pkey PRIMARY KEY (id),
  CONSTRAINT events_sale_window_check CHECK (
    sale_start_time IS NULL OR (sale_end_time IS NOT NULL AND sale_start_time < sale_end_time)
  ),
  CONSTRAINT events_city_fkey FOREIGN KEY (city) REFERENCES public.cities(id),
  CONSTRAINT events_category_fkey FOREIGN KEY (category) REFERENCES public.categories(id)
);

CREATE TABLE public.orders (
  user_id uuid NOT NULL,
  total_amount numeric NOT NULL,
  status public.order_status DEFAULT 'PAYMENT_PROCESSING'::order_status,
  expires_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  order_code bigint NOT NULL DEFAULT nextval('orders_order_code_seq'::regclass),
  refund_bank_error character varying,
  refund_snapshot jsonb,
  checkout_url text,
  payment_info jsonb,
  CONSTRAINT orders_pkey PRIMARY KEY (order_code),
  CONSTRAINT orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id)
);

CREATE TABLE public.seats (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  seat_number character varying NOT NULL,
  price numeric NOT NULL,
  held_price numeric,
  status public.seat_status DEFAULT 'AVAILABLE'::seat_status,
  reserved_by uuid,
  reserved_until timestamp with time zone,
  created_at timestamp with time zone DEFAULT now(),
  zone_name character varying DEFAULT 'STANDARD'::character varying,
  current_order_code bigint,
  CONSTRAINT seats_pkey PRIMARY KEY (id),
  CONSTRAINT seats_current_order_code_fkey FOREIGN KEY (current_order_code) REFERENCES public.orders(order_code),
  CONSTRAINT seats_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id),
  CONSTRAINT seats_locked_by_fkey FOREIGN KEY (reserved_by) REFERENCES public.users(id)
);

CREATE INDEX seats_reserved_session_idx ON public.seats (reserved_by, event_id)
  WHERE status = 'RESERVED' AND current_order_code IS NULL;

CREATE TABLE public.order_items (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  seat_id uuid NOT NULL,
  price numeric NOT NULL,
  order_code bigint NOT NULL,
  CONSTRAINT order_items_pkey PRIMARY KEY (id),
  CONSTRAINT order_items_seat_id_fkey FOREIGN KEY (seat_id) REFERENCES public.seats(id),
  CONSTRAINT order_items_order_code_fkey FOREIGN KEY (order_code) REFERENCES public.orders(order_code)
);

CREATE TABLE public.system_audit_logs (
  id bigint NOT NULL DEFAULT nextval('system_audit_logs_id_seq'::regclass),
  trace_id character varying,
  created_at timestamp with time zone DEFAULT now(),
  level character varying DEFAULT 'INFO'::character varying,
  category character varying NOT NULL,
  action character varying NOT NULL,
  user_id uuid,
  user_email character varying,
  order_code bigint,
  event_id uuid,
  seat_codes text[] DEFAULT '{}'::text[],
  status_code integer,
  reason_code character varying,
  message text,
  prev_state jsonb,
  next_state jsonb,
  metadata jsonb DEFAULT '{}'::jsonb,
  CONSTRAINT system_audit_logs_pkey PRIMARY KEY (id)
);

CREATE TABLE public.pending_registrations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email character varying NOT NULL,
  full_name character varying NOT NULL,
  password_hash text NOT NULL,
  phone character varying NOT NULL,
  status character varying NOT NULL DEFAULT 'PENDING'::character varying CHECK (status::text = ANY (ARRAY['PENDING'::character varying, 'COMPLETED'::character varying, 'EXPIRED'::character varying, 'CANCELLED'::character varying]::text[])),
  expires_at timestamp with time zone NOT NULL,
  created_user_id uuid UNIQUE,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  completed_at timestamp with time zone,
  CONSTRAINT pending_registrations_pkey PRIMARY KEY (id),
  CONSTRAINT pending_registrations_created_user_fkey FOREIGN KEY (created_user_id) REFERENCES public.users(id)
);

CREATE TABLE public.registration_otps (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  registration_id uuid NOT NULL,
  otp_hash text NOT NULL,
  status character varying NOT NULL DEFAULT 'PENDING'::character varying CHECK (status::text = ANY (ARRAY['PENDING'::character varying, 'VERIFIED'::character varying, 'EXPIRED'::character varying, 'REVOKED'::character varying, 'LOCKED'::character varying]::text[])),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at timestamp with time zone NOT NULL,
  next_resend_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  verified_at timestamp with time zone,
  CONSTRAINT registration_otps_pkey PRIMARY KEY (id),
  CONSTRAINT registration_otps_registration_fkey FOREIGN KEY (registration_id) REFERENCES public.pending_registrations(id)
);

ALTER SEQUENCE public.orders_order_code_seq OWNED BY public.orders.order_code;

ALTER SEQUENCE public.system_audit_logs_id_seq OWNED BY public.system_audit_logs.id;

COMMIT;
