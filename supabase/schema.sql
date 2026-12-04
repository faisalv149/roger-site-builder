-- Roger Site Builder storage on Supabase. Run once: Supabase → SQL Editor → paste → Run.
-- Records (builds, conversations, publishes) live here; generated site files go in the private "roger"
-- Storage bucket, which the app creates by itself. The app uses the service role key, which bypasses RLS;
-- RLS stays on with no policies, so the public anon key can't read any of it.
create table if not exists public.roger_docs (
  collection text not null,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (collection, id)
);
alter table public.roger_docs enable row level security;
-- Roger lists a collection by asking first for its count and latest change (cheap egress): this index keeps that fast.
create index if not exists roger_docs_collection_updated on public.roger_docs (collection, updated_at desc);
-- the database stamps every write with its own clock (one clock for the web functions and the worker), so a change is
-- never stamped earlier than one already there
create or replace function public.roger_docs_touch() returns trigger language plpgsql as $$
begin new.updated_at := clock_timestamp(); return new; end $$;
drop trigger if exists roger_docs_touch on public.roger_docs;
create trigger roger_docs_touch before insert or update on public.roger_docs for each row execute function public.roger_docs_touch();
