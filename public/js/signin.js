import { db } from './session.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const $ = s => document.querySelector(s);
const say = text => { $('#said').textContent = text; };
const providers = [...document.querySelectorAll('[data-provider]')];

const { data } = await db.auth.getSession();
if (data.session) location.replace('/account');
if (new URLSearchParams(location.search).has('failed')) say('Sign-in was not finished. Try again, or use a username.');

/* ---------- Google and Discord ---------- */

// a button only works once its provider is switched on in Supabase
fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } }).then(r => r.json()).then(({ external }) => {
  for (const b of providers) b.disabled = !external[b.dataset.provider];
  $('#soon').hidden = providers.every(b => !b.disabled);
}).catch(() => say('The sign-in service did not answer. Check your connection and reload the page.'));

for (const button of providers) button.onclick = async () => {
  say(`Opening ${button.dataset.name}…`);
  const { error } = await db.auth.signInWithOAuth({ provider: button.dataset.provider, options: { redirectTo: location.origin + '/account' } });
  if (error) say(`${button.dataset.name} could not be reached. Check your connection and try again.`);
};

/* ---------- username and password ---------- */

let creating = false;
function mode(create) {
  creating = create;
  $('#modeIn').ariaPressed = !create; $('#modeNew').ariaPressed = create;
  $('#go').textContent = create ? 'Create account' : 'Sign in';
  $('#password').autocomplete = create ? 'new-password' : 'current-password';
  $('#rules').hidden = !create;
  say('');
}
$('#modeIn').onclick = () => mode(false);
$('#modeNew').onclick = () => mode(true);
$('#show').onchange = e => { $('#password').type = e.target.checked ? 'text' : 'password'; };

const WHY = {
  invalid_credentials: 'That username and password do not match.',
  user_already_exists: 'That username is taken. Choose another.',
  weak_password: 'Choose a longer password, 8 characters or more.',
  over_request_rate_limit: 'Too many tries. Wait a few minutes, then try again.',
};
$('#form').onsubmit = async e => {
  e.preventDefault();
  const username = $('#username').value.trim(), password = $('#password').value;
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) { say('A username has 3 to 20 letters, digits or underscores.'); $('#username').focus(); return; }
  if (password.length < 8) { say('A password has at least 8 characters.'); $('#password').focus(); return; }
  $('#go').disabled = true;
  say(creating ? 'Creating your account…' : 'Signing in…');
  // stored as an address on this site that receives no mail, see supabase/migrations
  const email = `${username.toLowerCase()}@redline-strategy.pages.dev`;
  const { error } = creating
    ? await db.auth.signUp({ email, password, options: { data: { full_name: username } } })
    : await db.auth.signInWithPassword({ email, password });
  if (!error) { location.replace('/account'); return; }
  $('#go').disabled = false;
  say(WHY[error.code] || 'That did not work. Check your connection and try again.');
};
// coming back with the browser's Back button
addEventListener('pageshow', e => { if (e.persisted) { $('#go').disabled = false; say(''); } });
