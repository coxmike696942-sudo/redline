-- Usernames, the player's card and the record of campaigns fought on the website.

-- A username account is stored as name@redline-strategy.pages.dev, an address no one can receive
-- mail at. Real addresses may only come from Google or Discord, which have checked them: otherwise
-- anyone could take somebody else's address and share the account when its owner signs in.
create function public.guard_email() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.email is distinct from old.email then raise exception 'addresses cannot be changed'; end if;
  elsif coalesce(new.raw_app_meta_data ->> 'provider', 'email') = 'email'
    and coalesce(new.email, '') !~ '^[a-z0-9_]{3,20}@redline-strategy\.pages\.dev$' then
    raise exception 'usernames only';
  end if;
  return new;
end $$;
revoke all on function public.guard_email() from public, anon, authenticated;
create trigger guard_email before insert or update of email on auth.users for each row execute function public.guard_email();

alter table public.profiles
  add column motto text not null default '' check (char_length(motto) <= 60),
  add column colour text not null default 'red' check (colour in ('red', 'blue', 'ink', 'forest', 'ochre', 'plum', 'teal', 'slate')),
  add column pattern text not null default 'contours' check (pattern in ('plain', 'contours', 'grid', 'stripes', 'rays')),
  add column home_country text check (home_country ~ '^[A-Z]{3}$');
grant update (motto, colour, pattern, home_country) on public.profiles to authenticated;

create table public.campaigns (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  country text not null check (country ~ '^[A-Z]{3}$'),
  union_name text check (char_length(union_name) <= 60),
  gained int not null check (gained between -2000 and 2000),
  held int not null check (held between 0 and 2000),
  fought_at timestamptz not null default now()
);
create index campaigns_by_person on public.campaigns (user_id, fought_at desc);
alter table public.campaigns enable row level security;
revoke all on public.campaigns from anon, authenticated;
grant select, delete on public.campaigns to authenticated;
grant insert (country, union_name, gained, held) on public.campaigns to authenticated;
create policy "read own campaigns" on public.campaigns for select to authenticated using ((select auth.uid()) = user_id);
create policy "add own campaigns" on public.campaigns for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "delete own campaigns" on public.campaigns for delete to authenticated using ((select auth.uid()) = user_id);

-- the newest hundred are kept, so nobody can fill the database
create function public.trim_campaigns() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.campaigns where user_id = new.user_id and id not in
    (select id from public.campaigns where user_id = new.user_id order by id desc limit 100);
  return null;
end $$;
revoke all on function public.trim_campaigns() from public, anon, authenticated;
create trigger trim_campaigns after insert on public.campaigns for each row execute function public.trim_campaigns();
