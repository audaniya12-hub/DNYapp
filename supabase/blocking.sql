-- DNY: block users by email.
-- Already applied to the live database. Keep this file as the record and to rebuild the setup.
--
-- HOW TO BLOCK (Supabase SQL Editor):
--   select public.dny_block_user('person@email.com', 'reason');
-- HOW TO UNBLOCK:
--   select public.dny_unblock_user('person@email.com');
-- HOW TO SEE WHO IS BLOCKED:
--   select * from public.dny_blocked_emails order by blocked_at desc;
--
-- Blocking does five things:
--   1. Saves the email so it can never sign up again (gmail dots and +tags are ignored).
--   2. Bans the login in Supabase Auth.
--   3. Closes the person's rows in user_data, push_subscriptions and push_reminders.
--   4. Makes every app function refuse the person with the error account_blocked.
--   5. Deletes their reminders and push subscriptions, and turns off their sharing.
-- Only the database owner can run the two admin functions. App users cannot.

-- ===== Tables =====
create table if not exists public.dny_blocked_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reason text not null default '',
  blocked_at timestamptz not null default now()
);
alter table public.dny_blocked_users enable row level security;
drop policy if exists "own block status" on public.dny_blocked_users;
create policy "own block status" on public.dny_blocked_users
  for select to authenticated using (auth.uid() = user_id);

create table if not exists public.dny_blocked_emails (
  email text primary key,
  reason text not null default '',
  blocked_at timestamptz not null default now()
);
alter table public.dny_blocked_emails enable row level security;

-- ===== Helpers =====
create or replace function public.dny_is_blocked()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (select 1 from public.dny_blocked_users where user_id = auth.uid());
$$;

create or replace function public.dny_guard()
returns void
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if auth.uid() is not null
     and exists (select 1 from public.dny_blocked_users where user_id = auth.uid()) then
    raise exception 'account_blocked';
  end if;
end;
$$;

-- Lowercase, drop +tags, and for gmail also drop dots.
create or replace function public.dny_norm_email(p text)
returns text
language plpgsql
immutable
set search_path to 'public'
as $$
declare
  e text := lower(trim(coalesce(p, '')));
  l text := split_part(e, '@', 1);
  d text := split_part(e, '@', 2);
begin
  l := split_part(l, '+', 1);
  if d in ('gmail.com', 'googlemail.com') then
    l := replace(l, '.', '');
    d := 'gmail.com';
  end if;
  return l || '@' || d;
end;
$$;
revoke all on function public.dny_norm_email(text) from public, anon, authenticated;

-- ===== Stop blocked emails from signing up =====
create or replace function public.dny_block_signup()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.email is not null
     and exists (select 1 from public.dny_blocked_emails where email = public.dny_norm_email(new.email)) then
    raise exception 'email_blocked';
  end if;
  return new;
end;
$$;
revoke all on function public.dny_block_signup() from public, anon, authenticated;

drop trigger if exists dny_block_signup on auth.users;
create trigger dny_block_signup
  before insert on auth.users
  for each row execute function public.dny_block_signup();

-- ===== Admin functions (owner only) =====
create or replace function public.dny_block_user(p_email text, p_reason text default '')
returns text
language plpgsql
security definer
set search_path to 'public', 'auth'
as $$
declare
  n text := public.dny_norm_email(p_email);
  u record;
  cnt integer := 0;
begin
  if n !~ '^[^@]+@[^@]+\.[^@]+$' then return 'invalid email'; end if;

  insert into public.dny_blocked_emails (email, reason)
  values (n, left(coalesce(p_reason, ''), 200))
  on conflict (email) do update set reason = excluded.reason, blocked_at = now();

  for u in select id from auth.users where public.dny_norm_email(email) = n loop
    insert into public.dny_blocked_users (user_id, reason)
    values (u.id, left(coalesce(p_reason, ''), 200))
    on conflict (user_id) do update set reason = excluded.reason, blocked_at = now();

    update auth.users set banned_until = now() + interval '100 years' where id = u.id;
    delete from public.push_reminders where user_id = u.id;
    delete from public.push_subscriptions where user_id = u.id;
    update public.dny_progress set share = false, alerts = false, report = false where user_id = u.id;
    cnt := cnt + 1;
  end loop;

  return 'blocked ' || n || ' (accounts found: ' || cnt || ')';
end;
$$;

create or replace function public.dny_unblock_user(p_email text)
returns text
language plpgsql
security definer
set search_path to 'public', 'auth'
as $$
declare
  n text := public.dny_norm_email(p_email);
  u record;
  cnt integer := 0;
begin
  delete from public.dny_blocked_emails where email = n;

  for u in select id from auth.users where public.dny_norm_email(email) = n loop
    delete from public.dny_blocked_users where user_id = u.id;
    update auth.users set banned_until = null where id = u.id;
    cnt := cnt + 1;
  end loop;

  return 'unblocked ' || n || ' (accounts found: ' || cnt || ')';
end;
$$;

revoke all on function public.dny_block_user(text, text) from public, anon, authenticated;
revoke all on function public.dny_unblock_user(text) from public, anon, authenticated;

-- ===== Close the tables to blocked users =====
drop policy if exists "own insert" on public.user_data;
drop policy if exists "own select" on public.user_data;
drop policy if exists "own update" on public.user_data;
create policy "own insert" on public.user_data for insert
  with check (auth.uid() = user_id and not (select public.dny_is_blocked()));
create policy "own select" on public.user_data for select
  using (auth.uid() = user_id and not (select public.dny_is_blocked()));
create policy "own update" on public.user_data for update
  using (auth.uid() = user_id and not (select public.dny_is_blocked()))
  with check (auth.uid() = user_id and not (select public.dny_is_blocked()));

drop policy if exists "own delete" on public.push_subscriptions;
drop policy if exists "own insert" on public.push_subscriptions;
drop policy if exists "own select" on public.push_subscriptions;
drop policy if exists "own update" on public.push_subscriptions;
create policy "own delete" on public.push_subscriptions for delete
  using (auth.uid() = user_id and not (select public.dny_is_blocked()));
create policy "own insert" on public.push_subscriptions for insert
  with check (auth.uid() = user_id and not (select public.dny_is_blocked()));
create policy "own select" on public.push_subscriptions for select
  using (auth.uid() = user_id and not (select public.dny_is_blocked()));
create policy "own update" on public.push_subscriptions for update
  using (auth.uid() = user_id and not (select public.dny_is_blocked()))
  with check (auth.uid() = user_id and not (select public.dny_is_blocked()));

drop policy if exists "own select" on public.push_reminders;
create policy "own select" on public.push_reminders for select
  using (auth.uid() = user_id and not (select public.dny_is_blocked()));

-- ===== Make every app function refuse blocked users =====
-- Adds "perform public.dny_guard();" as the first line of each function.
-- dny_delete_account stays open on purpose. A blocked email cannot sign up again.
-- Run this block once. It skips functions that already have the guard.
-- Any new app function that uses auth.uid() needs the same line.
do $$
declare
  f record;
  d text;
  nd text;
begin
  for f in
    select p.oid, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'dny_accept_invite','dny_add_to_shared','dny_create_invite','dny_create_shared_habit',
        'dny_leave_shared','dny_my_code','dny_remove_friend','dny_reset_code','dny_respond_shared',
        'dny_set_progress','dny_set_reminders','dny_set_shared_check','dny_sharing_overview',
        'dny_submit_rating'
      )
  loop
    d := pg_get_functiondef(f.oid);
    continue when d like '%dny_guard%';
    nd := regexp_replace(d, '\mbegin\M', E'begin\n  perform public.dny_guard();', 'i');
    if nd = d then
      raise exception 'could not guard %', f.proname;
    end if;
    execute nd;
  end loop;
end $$;
