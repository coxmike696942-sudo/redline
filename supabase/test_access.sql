-- Two pretend people try to reach each other's rows. Always ends in an error on purpose, so that
-- nothing is kept: "ACCESS PASSED" is the good one. Run: supabase db query --remote -f supabase/test_access.sql
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); n int; bad text := ''; j jsonb; k jsonb; t text; u text; room uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
    (a, 'ann_' || left(a::text, 8) || '@redline-strategy.pages.dev', '{"full_name":"  Ann  "}', '{"provider":"email"}'),
    (b, 'someone@example.com', '{"full_name":"Real Name"}', '{"provider":"google"}');
  begin insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), 'victim@example.com', '{"provider":"email"}'); bad := bad || ' unchecked-address'; exception when raise_exception then null; end;
  begin update auth.users set email = 'victim@example.com' where id = a; bad := bad || ' address-change'; exception when raise_exception then null; end;
  insert into public.campaigns (user_id, country, gained, held) values (b, 'DEU', 5, 17);
  begin insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), 'admin@redline-strategy.pages.dev', '{"provider":"email"}'); bad := bad || ' reserved-login'; exception when raise_exception then null; end;
  if (select username from public.profiles where id = a) <> 'ann_' || left(a::text, 8) or (select username from public.profiles where id = b) is not null then bad := bad || ' usernames'; end if;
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

  -- setup, usernames
  begin update public.profiles set username = 'other_name' where id = a; bad := bad || ' login-renamed'; exception when raise_exception then null; end;
  begin update public.profiles set picture = 'https://example.com/x.jpg' where id = a; bad := bad || ' linked-picture'; exception when check_violation then null; end;
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  begin update public.profiles set onboarded_at = now() where id = b; bad := bad || ' setup-without-username'; exception when check_violation then null; end;
  begin update public.profiles set username = 'moderator' where id = b; bad := bad || ' reserved-name'; exception when raise_exception then null; end;
  begin update public.profiles set username = 'ann_' || left(a::text, 8) where id = b; bad := bad || ' name-taken-twice'; exception when unique_violation then null; end;
  t := 'bob_' || left(b::text, 8);
  begin perform public.link_approve('AAAA-AAAA'); bad := bad || ' game-before-setup'; exception when raise_exception then null; end;
  update public.profiles set username = t, onboarded_at = '2001-01-01', display_name = 'Bob', home_country = 'FRA', show_country = false where id = b;
  if (select onboarded_at from public.profiles where id = b) < now() - interval '1 day' then bad := bad || ' false-date'; end if;
  begin update public.profiles set username = 'bob_again' where id = b; bad := bad || ' renamed-later'; exception when raise_exception then null; end;
  if public.username_free(t) or public.username_free('admin') or not public.username_free('free_' || left(b::text, 8)) then bad := bad || ' free-names'; end if;

  -- a private page stays private
  if public.player_page(t) is not null then bad := bad || ' private-page-open'; end if;
  update public.profiles set public_page = true where id = b;
  j := public.player_page(t);
  if j ->> 'name' is distinct from 'Bob' or j ->> 'country' is not null or (j ->> 'gained')::int <> 5 then bad := bad || ' page-wrong'; end if;

  -- the game signs in: a stranger's code, the right one, once
  reset role; set local role anon;
  j := public.link_start();
  if public.link_poll(j ->> 'secret') ->> 'state' <> 'waiting' or public.link_poll('nonsense') ->> 'state' <> 'gone' then bad := bad || ' poll'; end if;
  begin perform public.link_approve(j ->> 'code'); bad := bad || ' visitor-approves'; exception when insufficient_privilege then null; end;
  begin perform public.game_user('x'); bad := bad || ' inner-function-open'; exception when insufficient_privilege then null; end;
  begin perform public.card_of(b); bad := bad || ' cards-open'; exception when insufficient_privilege then null; end;
  begin select count(*) into n from public.game_devices; bad := bad || ' visitors-read-devices'; exception when insufficient_privilege then null; end;
  begin select count(*) into n from public.game_links; bad := bad || ' visitors-read-links'; exception when insufficient_privilege then null; end;
  reset role; set local role authenticated;
  if not public.link_approve(lower(j ->> 'code')) or public.link_approve(j ->> 'code') then bad := bad || ' approve'; end if;
  begin perform hash from public.game_devices; bad := bad || ' token-hash-readable'; exception when insufficient_privilege then null; end;
  begin select count(*) into n from public.game_tickets; bad := bad || ' tickets-readable'; exception when insufficient_privilege then null; end;
  reset role; set local role anon;
  j := public.link_poll(j ->> 'secret'); t := j ->> 'token';
  if j ->> 'state' <> 'done' or public.game_me(t) ->> 'name' <> 'Bob' or public.game_me('nonsense') is not null then bad := bad || ' game-sign-in'; end if;

  -- rooms: Bob hosts, Ann joins
  reset role;
  u := 'token-of-ann'; insert into public.game_devices (user_id, hash) values (a, encode(sha256(u::bytea), 'hex'));
  set local role anon;
  room := public.room_open(t);
  if public.room_open('nonsense') is not null or public.room_ticket('nonsense', room) ->> 'state' <> 'signed out' or public.room_ticket(u, gen_random_uuid()) ->> 'state' <> 'gone' then bad := bad || ' room-without-account'; end if;
  k := public.room_ticket(u, room);
  if k ->> 'state' <> 'ok' or k -> 'host' ->> 'name' <> 'Bob' then bad := bad || ' ticket'; end if;
  if public.room_admit(u, k ->> 'ticket') is not null then bad := bad || ' admitted-by-a-stranger'; end if;
  if public.room_admit(t, k ->> 'ticket') ->> 'name' is distinct from 'Mine' then bad := bad || ' not-admitted'; end if;
  if public.room_admit(t, k ->> 'ticket') is not null then bad := bad || ' ticket-twice'; end if;
  reset role; set local role authenticated;
  update public.profiles set blocked = array['ann_' || left(a::text, 8)] where id = b;
  reset role; set local role anon;
  if public.room_ticket(u, room) ->> 'state' <> 'blocked' then bad := bad || ' blocked-gets-in'; end if;

  -- the second step
  reset role;
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret) values (gen_random_uuid(), b, 'totp', 'verified', now(), now(), 'x');
  set local role authenticated;
  select count(*) into n from public.profiles; if n <> 0 then bad := bad || ' reads-without-second-step'; end if;
  select count(*) into n from public.game_devices; if n <> 0 then bad := bad || ' devices-without-second-step'; end if;
  begin perform public.link_approve('AAAA-AAAA'); bad := bad || ' game-without-second-step'; exception when raise_exception then null; end;
  begin perform public.delete_my_account(); bad := bad || ' deletes-without-second-step'; exception when raise_exception then null; end;
  begin perform public.new_recovery_code(); bad := bad || ' recovery-without-second-step'; exception when raise_exception then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select count(*) into n from public.profiles; if n <> 1 then bad := bad || ' second-step-refused'; end if;
  t := public.new_recovery_code();
  if t !~ '^([0-9A-F]{5}-){3}[0-9A-F]{5}$' then bad := bad || ' recovery-form'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  if public.use_recovery_code('00000-00000-00000-00000') or not public.use_recovery_code(lower(t)) or public.use_recovery_code(t) then bad := bad || ' recovery'; end if;
  select count(*) into n from public.profiles; if n <> 1 then bad := bad || ' locked-after-recovery'; end if;
  delete from public.game_devices; get diagnostics n = row_count; if n <> 1 then bad := bad || ' removes-devices-' || n; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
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
