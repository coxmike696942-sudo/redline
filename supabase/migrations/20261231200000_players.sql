-- First-time setup, privacy, two-step sign-in, and signing in from the game.

alter table public.profiles
  add column username text unique check (username ~ '^[a-z0-9_]{3,20}$'),
  add column picture text check (length(picture) <= 40000 and picture ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'),
  add column onboarded_at timestamptz,
  add column public_page boolean not null default false,
  add column show_picture boolean not null default true,
  add column show_country boolean not null default true,
  add column keep_record boolean not null default true,
  add column blocked text[] not null default '{}' check (cardinality(blocked) <= 100 and length(array_to_string(blocked, ',', '')) <= 2100),
  add constraint set_up_needs_username check (onboarded_at is null or username is not null);
grant update (username, picture, onboarded_at, public_page, show_picture, show_country, keep_record, blocked) on public.profiles to authenticated;

create function public.reserved_name(wanted text) returns boolean language sql immutable set search_path = '' as $$
  select wanted ~ '^(admin|administrator|mod|moderator|redline.*|staff|support|system|official|owner|root|security|help)$';
$$;
revoke all on function public.reserved_name(text) from public, anon, authenticated;

update public.profiles p set username = split_part(u.email, '@', 1) from auth.users u
  where u.id = p.id and u.email ~ '^[a-z0-9_]{3,20}@redline-strategy\.pages\.dev$';

-- a username account has its name from the start; Google and Discord players choose one during setup.
-- Google hands over a person's real name, so that is never used.
create or replace function public.new_profile() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  wanted text := btrim(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), 32));
  login text := substring(new.email from '^([a-z0-9_]{3,20})@redline-strategy\.pages\.dev$');
begin
  if public.reserved_name(login) then raise exception 'reserved username'; end if;
  if coalesce(new.raw_app_meta_data ->> 'provider', '') = 'google' or char_length(wanted) < 2 then wanted := 'Commander'; end if;
  insert into public.profiles (id, display_name, username) values (new.id, wanted, login);
  return new;
end $$;

-- a username is chosen once: other players know, and block, each other by it
create function public.guard_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.username is distinct from old.username then
    if old.onboarded_at is not null or exists (select from auth.users where id = old.id and email like '%@redline-strategy.pages.dev') then
      raise exception 'usernames cannot be changed';
    end if;
    if public.reserved_name(new.username) then raise exception 'reserved username'; end if;
  end if;
  new.onboarded_at := case when old.onboarded_at is not null then old.onboarded_at when new.onboarded_at is not null then now() end;
  return new;
end $$;
revoke all on function public.guard_profile() from public, anon, authenticated;
create trigger guard_profile before update on public.profiles for each row execute function public.guard_profile();

create function public.username_free(wanted text) returns boolean language sql stable security definer set search_path = '' as $$
  select wanted ~ '^[a-z0-9_]{3,20}$' and not public.reserved_name(wanted) and not exists (select from public.profiles where username = wanted);
$$;
revoke all on function public.username_free(text) from public;
grant execute on function public.username_free(text) to anon, authenticated;

-- ------------------------------------------------------------ two-step sign-in

-- true unless this person has an authenticator app and has not given its code in this session
create function public.passed_2fa() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    or not exists (select from auth.mfa_factors where user_id = (select auth.uid()) and status = 'verified');
$$;
revoke all on function public.passed_2fa() from public, anon;
grant execute on function public.passed_2fa() to authenticated;
create policy "second step first" on public.profiles as restrictive for all to authenticated using ((select public.passed_2fa()));
create policy "second step first" on public.campaigns as restrictive for all to authenticated using ((select public.passed_2fa()));

create or replace function public.delete_my_account() returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.passed_2fa() then raise exception 'second step first'; end if;
  delete from auth.users where id = (select auth.uid());
end $$;

-- one code to write down, for a lost phone: it switches the second step off. 80 random bits, kept hashed
create table public.recovery (user_id uuid primary key references auth.users (id) on delete cascade, hash text not null);
alter table public.recovery enable row level security;
revoke all on public.recovery from anon, authenticated;

create function public.new_recovery_code() returns text language plpgsql security definer set search_path = '' as $$
declare code text := upper(substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 21, 10) || substr(replace(gen_random_uuid()::text, '-', ''), 21, 10));
begin
  if (select auth.uid()) is null or not public.passed_2fa() then raise exception 'second step first'; end if;
  insert into public.recovery values ((select auth.uid()), encode(sha256(code::bytea), 'hex')) on conflict (user_id) do update set hash = excluded.hash;
  return regexp_replace(code, '(.{5})(?=.)', '\1-', 'g');
end $$;
create function public.use_recovery_code(code text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.recovery where user_id = (select auth.uid()) and hash = encode(sha256(upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'))::bytea), 'hex');
  if not found then return false; end if;
  delete from auth.mfa_factors where user_id = (select auth.uid());
  return true;
end $$;
revoke all on function public.new_recovery_code(), public.use_recovery_code(text) from public, anon;
grant execute on function public.new_recovery_code(), public.use_recovery_code(text) to authenticated;

-- ------------------------------------------------------------ what other players may see

create function public.card_of(who uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('username', username, 'name', display_name, 'colour', colour,
    'picture', case when show_picture then picture end, 'flag', case when show_picture then avatar end,
    'country', case when show_country then home_country end)
  from public.profiles where id = who;
$$;
revoke all on function public.card_of(uuid) from public, anon, authenticated;

create function public.player_page(wanted text) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.card_of(p.id) || jsonb_build_object('motto', motto, 'pattern', pattern, 'joined', p.created_at,
    'campaigns', (select count(*) from public.campaigns where user_id = p.id),
    'gained', (select coalesce(sum(greatest(gained, 0)), 0) from public.campaigns where user_id = p.id))
  from public.profiles p where username = lower(wanted) and public_page and onboarded_at is not null;
$$;
revoke all on function public.player_page(text) from public;
grant execute on function public.player_page(text) to anon, authenticated;

-- ------------------------------------------------------------ signing in from the game
-- The game shows a code and opens the website. The player signs in there and approves the code; the
-- game then gets a token of its own, which can do nothing but play online. Secrets are kept hashed.

create table public.game_links (secret text primary key, code text not null unique, user_id uuid references auth.users (id) on delete cascade, expires timestamptz not null default now() + interval '15 minutes');
create table public.game_devices (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade, hash text not null unique, created_at timestamptz not null default now(), seen_at timestamptz not null default now());
create index game_devices_by_person on public.game_devices (user_id);
create table public.game_rooms (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade, created_at timestamptz not null default now());
create index game_rooms_by_person on public.game_rooms (user_id);
create table public.game_tickets (hash text primary key, room uuid not null references public.game_rooms (id) on delete cascade, user_id uuid not null references auth.users (id) on delete cascade, expires timestamptz not null default now() + interval '2 minutes');
alter table public.game_links enable row level security;
alter table public.game_devices enable row level security;
alter table public.game_rooms enable row level security;
alter table public.game_tickets enable row level security;
revoke all on public.game_links, public.game_devices, public.game_rooms, public.game_tickets from anon, authenticated;
-- people see the games they are signed in on, and may sign them out
grant select (id, created_at, seen_at), delete on public.game_devices to authenticated;
create policy "read own devices" on public.game_devices for select to authenticated using ((select auth.uid()) = user_id);
create policy "remove own devices" on public.game_devices for delete to authenticated using ((select auth.uid()) = user_id);
create policy "second step first" on public.game_devices as restrictive for all to authenticated using ((select public.passed_2fa()));

create function public.link_start() returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  secret text := gen_random_uuid()::text || gen_random_uuid()::text;
  letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  dice bytea := uuid_send(gen_random_uuid()); code text := ''; i int;
begin
  delete from public.game_links where expires < now();
  if (select count(*) from public.game_links) > 5000 then raise exception 'busy'; end if;
  foreach i in array array[0, 1, 2, 3, 4, 5, 10, 11] loop code := code || substr(letters, get_byte(dice, i) % 32 + 1, 1); end loop;
  insert into public.game_links (secret, code) values (encode(sha256(secret::bytea), 'hex'), code);
  return jsonb_build_object('secret', secret, 'code', left(code, 4) || '-' || right(code, 4));
end $$;

create function public.link_approve(code text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.passed_2fa() then raise exception 'second step first'; end if;
  if not exists (select from public.profiles where id = (select auth.uid()) and onboarded_at is not null) then raise exception 'setup first'; end if;
  update public.game_links l set user_id = (select auth.uid())
    where l.code = upper(regexp_replace(link_approve.code, '[^A-Za-z0-9]', '', 'g')) and l.expires > now() and l.user_id is null;
  return found;
end $$;

create function public.game_user(token text) returns uuid language sql stable security definer set search_path = '' as $$
  select user_id from public.game_devices where hash = encode(sha256(token::bytea), 'hex');
$$;

create function public.link_poll(secret text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare who uuid; token text := gen_random_uuid()::text || gen_random_uuid()::text; h text := encode(sha256(secret::bytea), 'hex');
begin
  if not exists (select from public.game_links l where l.secret = h and l.expires > now()) then return '{"state":"gone"}'; end if;
  delete from public.game_links l where l.secret = h and l.user_id is not null returning l.user_id into who;
  if who is null then return '{"state":"waiting"}'; end if;
  insert into public.game_devices (user_id, hash) values (who, encode(sha256(token::bytea), 'hex'));
  delete from public.game_devices where user_id = who and id not in (select id from public.game_devices where user_id = who order by seen_at desc limit 10);
  return jsonb_build_object('state', 'done', 'token', token, 'me', public.card_of(who));
end $$;

create function public.game_me(token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare who uuid := public.game_user(token);
begin
  update public.game_devices set seen_at = now() where hash = encode(sha256(token::bytea), 'hex');
  return public.card_of(who);
end $$;

create function public.game_leave(token text) returns void language sql security definer set search_path = '' as $$
  delete from public.game_devices where hash = encode(sha256(token::bytea), 'hex');
$$;

-- a host opens a room; a friend asks for a ticket to that room and hands it to the host; the host
-- has it checked. A ticket works once, in one room, for two minutes.
create function public.room_open(token text) returns uuid language plpgsql security definer set search_path = '' as $$
declare who uuid := public.game_user(token); room uuid;
begin
  if who is null then return null; end if;
  delete from public.game_rooms where user_id = who or created_at < now() - interval '7 days';
  insert into public.game_rooms (user_id) values (who) returning id into room;
  return room;
end $$;

create function public.room_ticket(token text, room uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare who uuid := public.game_user(token); boss uuid; ticket text := gen_random_uuid()::text || gen_random_uuid()::text;
begin
  if who is null then return '{"state":"signed out"}'; end if;
  select user_id into boss from public.game_rooms where id = room;
  if boss is null then return '{"state":"gone"}'; end if;
  if exists (select from public.profiles a, public.profiles b where a.id = who and b.id = boss and (b.username = any (a.blocked) or a.username = any (b.blocked))) then return '{"state":"blocked"}'; end if;
  delete from public.game_tickets where expires < now() or (user_id = who and game_tickets.room = room_ticket.room);
  insert into public.game_tickets (hash, room, user_id) values (encode(sha256(ticket::bytea), 'hex'), room, who);
  return jsonb_build_object('state', 'ok', 'ticket', ticket, 'host', public.card_of(boss));
end $$;

create function public.room_admit(token text, ticket text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  delete from public.game_tickets t using public.game_rooms r
    where t.hash = encode(sha256(ticket::bytea), 'hex') and t.expires > now() and r.id = t.room and r.user_id = public.game_user(token)
    returning t.user_id into who;
  return public.card_of(who);
end $$;

revoke all on function public.link_start(), public.link_approve(text), public.game_user(text), public.link_poll(text), public.game_me(text), public.game_leave(text),
  public.room_open(text), public.room_ticket(text, uuid), public.room_admit(text, text) from public, anon, authenticated;
grant execute on function public.link_start(), public.link_poll(text), public.game_me(text), public.game_leave(text),
  public.room_open(text), public.room_ticket(text, uuid), public.room_admit(text, text) to anon;
grant execute on function public.link_approve(text) to authenticated;
