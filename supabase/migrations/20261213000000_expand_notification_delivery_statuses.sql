-- Expand notification_deliveries.status CHECK constraint to support full delivery lifecycle
-- and add persistent webhook event deduplication table.
-- Preserves all existing rows; non-destructive.

alter table public.notification_deliveries
  drop constraint if exists notification_deliveries_status_check;

alter table public.notification_deliveries
  add constraint notification_deliveries_status_check
  check (
    status = any (
      array[
        'pending'::text,
        'sending'::text,
        'accepted'::text,
        'delivered'::text,
        'failed'::text,
        'bounced'::text,
        'complained'::text,
        'skipped'::text
      ]
    )
  );

create table if not exists public.processed_webhook_events (
  svix_id text primary key,
  event_type text not null,
  provider_id text,
  processed_at timestamptz not null default now()
);

alter table public.processed_webhook_events enable row level security;

revoke all on table public.processed_webhook_events from public;
revoke all on table public.processed_webhook_events from anon, authenticated;
grant all on table public.processed_webhook_events to service_role;
