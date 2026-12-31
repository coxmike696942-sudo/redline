-- Two pretend people try to reach each other's rows. Always ends in an error on purpose, so that
-- nothing is kept: "ACCESS PASSED" is the good one. Run: supabase db query --remote -f supabase/test_access.sql
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); n int; bad text := '';
begin
  insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
    (a, 'ann_' || left(a::text, 8) || '@redline-strategy.pages.dev', '{"full_name":"  Ann  "}', '{"provider":"email"}'),
    (b, 'someone@example.com', '{}', '{"provider":"google"}');
  begin insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), 'victim@example.com', '{"provider":"email"}'); bad := bad || ' unchecked-address'; exception when raise_exception then null; end;
  begin update auth.users set email = 'victim@example.com' where id = a; bad := bad || ' address-change'; exception when raise_exception then null; end;
  insert into public.campaigns (user_id, country, gained, held) values (b, 'DEU', 5, 17);
  if (select display_name from public.profiles where id = a) <> 'Ann' then bad := bad || ' name-from-provider'; end if;
  if (select display_name from public.profiles where id = b) <> 'Commander' then bad := bad || ' default-name'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.profiles; if n <> 1 then bad := bad || ' reads-others'; end if;
  update public.profiles set display_name = 'Mine' where id = a; get diagnostics n = row_count; if n <> 1 then bad := bad || ' cannot-edit-own'; end if;
  update public.profiles set display_name = 'Taken' where id = b; get diagnostics n = row_count; if n <> 0 then bad := bad || ' edits-others'; end if;
  begin update public.profiles set id = b where id = a; bad := bad || ' changes-id'; exception when insufficient_privilege then null; end;
  begin insert into public.profiles (id, display_name) values (gen_random_uuid(), 'Extra'); bad := bad || ' inserts'; exception when insufficient_privilege then null; end;
  insert into public.campaigns (country, gained, held) select 'FRA', 1, 20 from generate_series(1, 105);
  select count(*) into n from public.campaigns; if n <> 100 then bad := bad || ' campaigns-seen-' || n; end if;
  begin insert into public.campaigns (user_id, country, gained, held) values (b, 'FRA', 1, 1); bad := bad || ' writes-for-others'; exception when insufficient_privilege then null; end;
  begin update public.campaigns set gained = 999; bad := bad || ' edits-record'; exception when insufficient_privilege then null; end;
  delete from public.campaigns where user_id = b; get diagnostics n = row_count; if n <> 0 then bad := bad || ' deletes-others-record'; end if;
  begin update public.profiles set colour = 'url(x)' where id = a; bad := bad || ' odd-colour'; exception when check_violation then null; end;
  begin delete from public.profiles; bad := bad || ' deletes'; exception when insufficient_privilege then null; end;
  begin update public.profiles set display_name = 'x' where id = a; bad := bad || ' short-name'; exception when check_violation then null; end;
  begin update public.profiles set avatar = '../x' where id = a; bad := bad || ' odd-avatar'; exception when check_violation then null; end;
  perform public.delete_my_account();
  reset role;
  if exists (select from public.profiles where id = a) or exists (select from auth.users where id = a) or exists (select from public.campaigns where user_id = a) then bad := bad || ' delete-leaves-data'; end if;
  if not exists (select from public.profiles where id = b) then bad := bad || ' delete-hits-others'; end if;

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  begin select count(*) into n from public.profiles; bad := bad || ' visitors-read'; exception when insufficient_privilege then null; end;
  begin select count(*) into n from public.campaigns; bad := bad || ' visitors-read-campaigns'; exception when insufficient_privilege then null; end;
  begin perform public.delete_my_account(); bad := bad || ' visitors-delete'; exception when insufficient_privilege then null; end;
  reset role;
  raise exception '%', case when bad = '' then 'ACCESS PASSED' else 'ACCESS FAILED:' || bad end;
end $$;
