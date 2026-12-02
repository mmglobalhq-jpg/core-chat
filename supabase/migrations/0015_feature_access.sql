-- 0015 — feature access: TRACE-only accounts for trace.mmglobal.us (2026-12-02)
--
-- Until now an account was either a full member (profiles.is_approved) or nothing.
-- Outside users may now sign up on trace.mmglobal.us and, once the owner approves
-- them, use the TRACE page and NOTHING else. Shape:
--
--   is_approved = true          full member: everything (unchanged meaning)
--   features    = '{trace}'     this one page only (checked by core-chat's
--                               requireUser(request, { feature: "trace" }))
--   signup_app  = 'trace'       where the account signed up; decides what an
--                               approval grants (the trace feature, never membership)
--
-- Every existing API route still requires is_approved, so a feature-only account is
-- refused everywhere else with no change to those routes. This migration also closes
-- the direct-database side door: until now ANY signed-in account (including an
-- unapproved one) could write its own rows in chats/messages/documents/notes and its
-- own folder of the user-docs bucket through PostgREST with the public anon key.
--
-- Additive and order-safe: the old app ignores the new columns, so this is applied
-- BEFORE the new image (whose gate selects `features` and would 503 without it).
--
-- Rollback (manual): drop the 5 restrictive policies + 2 triggers' new behaviour
-- (re-run 0001's handle_new_user), drop function is_member / guard_trace_approval,
-- then the columns. The revoked grants were never used by any client.

-- 1. Columns ---------------------------------------------------------------------
alter table public.profiles
  add column if not exists features text[] not null default '{}',
  add column if not exists signup_app text not null default 'chat';

alter table public.profiles drop constraint if exists profiles_signup_app_check;
alter table public.profiles
  add constraint profiles_signup_app_check check (signup_app in ('chat', 'trace'));

alter table public.profiles drop constraint if exists profiles_features_known;
alter table public.profiles
  add constraint profiles_features_known check (features <@ array['trace']::text[]);

-- 2. Sign-up trigger records where the account came from ------------------------
-- The value is client-supplied (signUp options.data). That is safe because it can
-- only NARROW what an approval grants: 'trace' -> the trace feature; anything else
-- -> 'chat', exactly the pre-existing behaviour. It never grants anything itself.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, first_name, last_name, username, email, signup_app)
  values (
    new.id,
    new.raw_user_meta_data ->> 'first_name',
    new.raw_user_meta_data ->> 'last_name',
    new.raw_user_meta_data ->> 'username',
    new.email,
    case when new.raw_user_meta_data ->> 'signup_app' = 'trace' then 'trace' else 'chat' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 3. A TRACE sign-up can never be silently promoted to full member ----------------
-- Belt and braces for the approval link (and any future admin tool): approving a
-- TRACE sign-up means granting `trace`. Making one a full member is a deliberate
-- two-field change: set signup_app = 'chat' in the same UPDATE.
create or replace function public.guard_trace_approval()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.is_approved and not old.is_approved and new.signup_app = 'trace' then
    raise exception 'profile % signed up for TRACE: grant the trace feature instead, '
      'or set signup_app = ''chat'' in the same update to make a full member', new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_trace_approval on public.profiles;
create trigger profiles_guard_trace_approval
  before update of is_approved on public.profiles
  for each row execute function public.guard_trace_approval();

-- 4. Members-only at the database layer -----------------------------------------
-- is_member(): the caller's own is_approved. SECURITY DEFINER so the policies below
-- do not need a policy on profiles to read it (and cannot recurse).
create or replace function public.is_member()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select coalesce((select is_approved from public.profiles where id = auth.uid()), false);
$$;
revoke all on function public.is_member() from public, anon;
grant execute on function public.is_member() to authenticated;

-- RESTRICTIVE policies AND with the existing *_own policies: own rows AND a member.
-- (select ...) makes Postgres evaluate it once per statement, not once per row.
drop policy if exists chats_members_only on public.chats;
create policy chats_members_only on public.chats as restrictive
  for all to authenticated
  using ((select public.is_member())) with check ((select public.is_member()));

drop policy if exists messages_members_only on public.messages;
create policy messages_members_only on public.messages as restrictive
  for all to authenticated
  using ((select public.is_member())) with check ((select public.is_member()));

drop policy if exists documents_members_only on public.documents;
create policy documents_members_only on public.documents as restrictive
  for all to authenticated
  using ((select public.is_member())) with check ((select public.is_member()));

drop policy if exists notes_members_only on public.notes;
create policy notes_members_only on public.notes as restrictive
  for all to authenticated
  using ((select public.is_member())) with check ((select public.is_member()));

drop policy if exists user_docs_members_only on storage.objects;
create policy user_docs_members_only on storage.objects as restrictive
  for all to authenticated
  using (bucket_id <> 'user-docs' or (select public.is_member()))
  with check (bucket_id <> 'user-docs' or (select public.is_member()));

-- 5. Grants no client uses --------------------------------------------------------
-- TRUNCATE ignores RLS entirely. PostgREST cannot issue it, but nothing should hold
-- it. Profiles are written only by the definer triggers and service_role, so the
-- browser roles lose write grants there too (RLS already had no write policy; this
-- keeps a future policy mistake from turning into self-approval).
revoke truncate, trigger, references on public.chats, public.messages, public.documents, public.profiles
  from anon, authenticated;
revoke insert, update, delete on public.profiles from anon, authenticated;
