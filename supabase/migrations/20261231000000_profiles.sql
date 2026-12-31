-- One row per person. Row Level Security: everyone sees and changes only their own.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 32 and display_name = btrim(display_name)),
  avatar text check (avatar ~ '^[A-Z]{3}$'),       -- a country's flag; empty means the Google or Discord picture
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

-- nobody gets more than they need: signed-in people read, and change two columns
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, avatar) on public.profiles to authenticated;

create policy "read own profile" on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
create policy "change own profile" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- a new sign-in gets its row at once
create function public.new_profile() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  wanted text := btrim(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), 32));
begin
  insert into public.profiles (id, display_name)
  values (new.id, case when char_length(wanted) >= 2 then wanted else 'Commander' end);
  return new;
end $$;
revoke all on function public.new_profile() from public, anon, authenticated;
create trigger new_profile after insert on auth.users for each row execute function public.new_profile();

-- people can delete themselves, and only themselves
create function public.delete_my_account() returns void language sql security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
