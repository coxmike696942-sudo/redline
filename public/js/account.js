import { db } from './session.js';

const $ = s => document.querySelector(s);
const say = text => { $('#said').textContent = text; };

// Google and Discord send people back here; the session is read from the address by the first call
const { data: { session } } = await db.auth.getSession();
if (!session) {
  const back = new URLSearchParams(location.search + '&' + location.hash.slice(1));
  location.replace(back.has('error') || back.has('code') ? '/signin?failed' : '/signin');
} else {
  if (location.search || location.hash) history.replaceState(null, '', '/account');
  start(session.user).catch(() => { $('#loading').textContent = 'Your account did not load. Check your connection and reload the page.'; });
}

async function start(user) {
  const countries = await (await fetch('/data/countries.json')).json();
  // the database only ever returns this person's own row
  const { data: profile, error } = await db.from('profiles').select('display_name, avatar, created_at').single();
  if (error) throw error;

  const photo = user.user_metadata.avatar_url || '';
  $('#avatar').append(new Option(photo ? `My ${user.app_metadata.provider === 'discord' ? 'Discord' : 'Google'} picture` : 'No flag', ''));
  for (const [code, name] of countries) $('#avatar').append(new Option(name, code));

  const show = () => {
    const flag = $('#avatar').value, picture = $('#picture');
    picture.hidden = !flag && !photo;
    if (!picture.hidden) picture.src = flag ? `/flags/${flag}.webp` : photo;
    picture.classList.toggle('photo', !flag);
  };
  $('#picture').onerror = () => { $('#picture').hidden = true; };
  $('#avatar').onchange = show;

  $('#title').textContent = profile.display_name;
  $('#name').value = profile.display_name;
  $('#avatar').value = profile.avatar || '';
  $('#since').textContent = new Date(profile.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  $('#email').textContent = user.email || 'not shared';
  show();
  $('#loading').hidden = true;
  $('#pass').hidden = false;

  $('#profile').onsubmit = async e => {
    e.preventDefault();
    const display_name = $('#name').value.trim();
    if (display_name.length < 2) { say('Your name needs at least 2 characters.'); $('#name').focus(); return; }
    $('#save').disabled = true;
    const { error } = await db.from('profiles').update({ display_name, avatar: $('#avatar').value || null }).eq('id', user.id);
    $('#save').disabled = false;
    if (!error) $('#title').textContent = display_name;
    say(error ? 'Not saved. Check your connection and try again.' : 'Saved.');
  };

  const leave = async () => { await db.auth.signOut({ scope: 'local' }); location.replace('/'); };
  $('#signout').onclick = leave;
  $('#delete').onclick = () => $('#sure').showModal();
  $('#sure').onclose = async () => {
    if ($('#sure').returnValue !== 'delete') return;
    const { error } = await db.rpc('delete_my_account');
    if (error) say('Your account was not deleted. Check your connection and try again.');
    else await leave();
  };
}
