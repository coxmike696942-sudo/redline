import { db, OWN, next, needsCode, openProviders, withProvider, useAnother } from './session.js';

const $ = s => document.querySelector(s);
const say = text => { $('#said').textContent = text; };
const query = new URLSearchParams(location.search);
const go = () => location.replace(next() || '/account');
const providers = [...document.querySelectorAll('[data-provider]')];

const { data } = await db.auth.getSession();
if (data.session) {
  if (query.get('step') === '2' || await needsCode()) secondStep();
  else go();
} else {
  if (query.has('failed')) say('That didn’t go through. Try again, or use a username.');
  if (next()) $('#why').textContent = 'Sign in here and the game signs in too.';
}

/* ---------- Google and Discord ---------- */

// a button only works once its provider is switched on in Supabase
openProviders().then(open => {
  for (const b of providers) b.disabled = !open[b.dataset.provider];
  $('#soon').hidden = providers.every(b => !b.disabled);
}).catch(() => say('We couldn’t reach the sign-in service. Check your connection and reload the page.'));

for (const button of providers) button.onclick = async () => {
  say(`Opening ${button.dataset.name}…`);
  const { error } = await withProvider(button.dataset.provider);
  if (error) say(`We couldn’t reach ${button.dataset.name}. Check your connection and try again.`);
};

/* ---------- username and password ---------- */

let creating = false;
function mode(create) {
  creating = create;
  $('#modeIn').ariaPressed = !create; $('#modeNew').ariaPressed = create;
  $('#title').textContent = create ? 'Nice to meet you' : 'Welcome back';
  $('#go').textContent = create ? 'Make my account' : 'Sign in';
  $('#password').autocomplete = create ? 'new-password' : 'current-password';
  $('#rules').hidden = !create;
  say('');
}
$('#modeIn').onclick = () => mode(false);
$('#modeNew').onclick = () => mode(true);
if (query.has('new')) mode(true);
$('#show').onchange = e => { $('#password').type = e.target.checked ? 'text' : 'password'; };

const WHY = {
  invalid_credentials: 'That username and password don’t match.',
  user_already_exists: 'Somebody already has that username. Try another.',
  weak_password: 'Pick a longer password, at least 8 characters.',
  over_request_rate_limit: 'That’s a lot of tries. Wait a few minutes and have another go.',
};
$('#form').onsubmit = async e => {
  e.preventDefault();
  const username = $('#username').value.trim(), password = $('#password').value;
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) { say('A username is 3 to 20 letters, digits or underscores.'); $('#username').focus(); return; }
  if (password.length < 8) { say('Your password needs at least 8 characters.'); $('#password').focus(); return; }
  $('#go').disabled = true;
  say(creating ? 'Making your account…' : 'Signing you in…');
  const name = username.toLowerCase(), email = name + OWN;
  let error = null;
  if (creating) {
    const { data: free } = await db.rpc('username_free', { wanted: name });
    if (free === false) error = { code: 'user_already_exists' };
    else ({ error } = await db.auth.signUp({ email, password, options: { data: { full_name: username } } }));
  } else ({ error } = await db.auth.signInWithPassword({ email, password }));
  $('#go').disabled = false;
  if (error) { say(WHY[error.code] || 'That didn’t work. Check your connection and try again.'); return; }
  if (await needsCode()) secondStep(); else go();
};
// coming back with the browser's Back button
addEventListener('pageshow', e => { if (e.persisted) { $('#go').disabled = false; say(''); } });

/* ---------- the second step ---------- */

function secondStep() {
  $('#first').hidden = true; $('#second').hidden = false; say('');
  let spare = false;
  $('#digits').focus();
  $('#lost').onclick = () => {
    spare = !spare; $('#digitsBox').hidden = spare; $('#spareBox').hidden = !spare;
    $('#ask').textContent = spare ? 'Type the recovery code you wrote down when you set this up.' : 'Open your authenticator app and type the six digits it shows for Redline.';
    $('#lost').textContent = spare ? 'I have my phone after all' : 'I lost my phone'; (spare ? $('#spare') : $('#digits')).focus(); say('');
  };
  $('#other').onclick = useAnother;
  $('#digits').oninput = e => { e.target.value = e.target.value.replace(/\D/g, ''); if (e.target.value.length === 6) $('#second').requestSubmit(); };
  let busy = false;
  $('#second').onsubmit = async e => {
    e.preventDefault(); if (busy) return; busy = true; say('Checking…');
    try {
      if (spare) {
        const { data: ok, error } = await db.rpc('use_recovery_code', { code: $('#spare').value });
        if (error) throw error;
        if (!ok) { say('That’s not the right recovery code.'); return; }
        await db.auth.refreshSession(); go();
      } else {
        // asked of the server: this browser may not know yet that the second step is on
        const { data: list, error } = await db.auth.mfa.listFactors(); if (error) throw error;
        if (!list.totp.length) { await db.auth.refreshSession(); go(); return; }
        const { error: wrong } = await db.auth.mfa.challengeAndVerify({ factorId: list.totp[0].id, code: $('#digits').value });
        if (wrong) { say(wrong.code === 'over_request_rate_limit' ? WHY.over_request_rate_limit : 'That code isn’t right. They change every 30 seconds, so try the one showing now.'); $('#digits').select(); return; }
        go();
      }
    } catch { say('That didn’t work. Check your connection and try again.'); } finally { busy = false; }
  };
}
