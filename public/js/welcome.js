// First time here: name, picture, privacy, two-step sign-in. Nothing is saved until each step is passed.
import { db, OWN, NAMES, next, enter, useAnother } from './session.js';
import { pictureChooser, switches, twoStep } from './parts.js';

const $ = s => document.querySelector(s);
const say = text => { $('#said').textContent = text; };
const steps = [...document.querySelectorAll('[data-step]')];

try {
  const { user, profile } = await enter('welcome');
  const countries = await fetch('/data/countries.json').then(r => r.json());
  const own = user.email?.endsWith(OWN), byLogin = own ? user.email.slice(0, -OWN.length) : '';
  const save = async change => { const { error } = await db.from('profiles').update(change).eq('id', user.id); if (error) throw error; };

  let at = 0;
  const show = (n, focus = true) => {
    at = n; say('');
    steps.forEach((s, i) => { s.hidden = i !== n; });
    $('#progress').replaceChildren(...steps.map((_, i) => Object.assign(document.createElement('i'), { className: i <= n ? 'done' : '' })));
    $('#progress').ariaLabel = `Step ${n + 1} of ${steps.length}`;
    if (focus) { steps[n].querySelector('h1').focus({ preventScroll: true }); scrollTo(0, 0); }
  };
  for (const b of document.querySelectorAll('.back')) b.onclick = () => show(at - 1);
  $('#as').textContent = own ? `You’re signed in as ${byLogin}.` : `You’re signed in with ${NAMES[user.app_metadata.provider] || 'an account'}${user.email ? ` as ${user.email}` : ''}.`;
  $('#notYou').hidden = false;
  $('#other').onclick = useAnother;

  // names
  $('#ign').value = profile.display_name === 'Commander' ? '' : profile.display_name.slice(0, 24);
  $('#handle').value = profile.username || '';
  $('#handle').disabled = own;
  if (own) $('#handleNote').textContent = 'This is how you sign in, so it stays the same.';
  let touched = own || !!profile.username;
  $('#handle').oninput = () => { touched = true; };
  $('#ign').oninput = e => { if (!touched) $('#handle').value = e.target.value.toLowerCase().normalize('NFD').replace(/[^a-z0-9_]+/g, '').slice(0, 20); };

  const value = { ...profile };
  pictureChooser($('#picture'), value, user.user_metadata.avatar_url, countries);
  switches($('#privacy'), value);
  let locked = false;
  await twoStep($('#twostep'), on => { locked = on; $('#finish').textContent = on ? 'Finish' : 'Skip this and finish'; });

  const pass = [
    async () => {
      const name = $('#ign').value.trim(), handle = $('#handle').value.trim().toLowerCase();
      if (name.length < 2) { say('Your name needs at least 2 characters.'); $('#ign').focus(); return false; }
      if (!/^[a-z0-9_]{3,20}$/.test(handle)) { say('A username is 3 to 20 letters, digits or underscores.'); $('#handle').focus(); return false; }
      const { error } = await db.from('profiles').update(own ? { display_name: name } : { display_name: name, username: handle }).eq('id', user.id);
      if (error?.code === '23505' || /reserved/.test(error?.message)) { say('Somebody already has that username. Try another.'); $('#handle').focus(); return false; }
      if (error) throw error;
    },
    () => save({ picture: value.picture, avatar: value.avatar }),
    () => save({ show_picture: value.show_picture, show_country: value.show_country, public_page: value.public_page, keep_record: value.keep_record }),
    () => save({ onboarded_at: new Date().toISOString() }),
  ];
  let busy = false;
  steps.forEach((form, i) => { form.onsubmit = async e => {
    e.preventDefault(); if (busy) return; busy = true;
    try { if (await pass[i]() === false) return; if (i === steps.length - 1) location.replace(next() || '/account'); else show(i + 1); }
    catch (err) { console.error(err); say('That didn’t save. Check your connection and try again.'); }
    finally { busy = false; }
  }; });
  show(0, false);
  $('#loading').hidden = true; $('#setup').hidden = false;
} catch (e) { console.error(e); $('#loading').textContent = 'Your account didn’t load. Check your connection and reload the page.'; }
