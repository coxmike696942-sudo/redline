import { db } from './session.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { COLOURS, PATTERNS, draw, rank } from './card.js';

const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const say = (text, where = '#said') => { $(where).textContent = text; };
const day = date => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const OWN = '@redline-strategy.pages.dev';       // the ending of username accounts
const NAMES = { google: 'Google', discord: 'Discord' };

// Google and Discord send people back here; the session is read from the address by the first call
const { data: { session } } = await db.auth.getSession();
const back = new URLSearchParams(location.search + '&' + location.hash.slice(1));
if (!session) location.replace(back.has('error') || back.has('code') ? '/signin?failed' : '/signin');
else {
  if (location.search || location.hash) history.replaceState(null, '', '/account');
  start(session.user).catch(e => { console.error(e); $('#loading').textContent = 'Your account did not load. Check your connection and reload the page.'; });
}

async function start(user) {
  // the database only ever returns this person's own rows
  const [countries, mine, fought] = await Promise.all([
    fetch('/data/countries.json').then(r => r.json()),
    db.from('profiles').select('display_name, avatar, motto, colour, pattern, home_country, created_at').single(),
    db.from('campaigns').select('country, union_name, gained, held, fought_at').order('fought_at', { ascending: false }),
  ]);
  if (mine.error || fought.error) throw mine.error || fought.error;
  const profile = mine.data, campaigns = fought.data, nameOf = Object.fromEntries(countries);
  const total = campaigns.reduce((sum, c) => sum + Math.max(0, c.gained), 0), grade = rank(total);

  /* ---------- the card ---------- */

  const photo = user.user_metadata.avatar_url || '';
  $('#avatar').append(new Option(photo ? 'My Google or Discord picture' : 'No picture', ''));
  $('#home').append(new Option('None', ''));
  for (const [code, name] of countries) { $('#avatar').append(new Option('Flag of ' + name, code)); $('#home').append(new Option(name, code)); }
  const choice = (group, value, label, colour) => {
    const input = el('input', { type: 'radio', name: group, value }), look = el('span', { textContent: colour ? '' : label });
    if (colour) { look.style.background = colour; input.ariaLabel = label; }
    return el('label', { title: label }, input, look);
  };
  $('#colours').append(...Object.entries(COLOURS).map(([k, v]) => choice('colour', k, k[0].toUpperCase() + k.slice(1), v)));
  $('#patterns').append(...Object.entries(PATTERNS).map(([k, v]) => choice('pattern', k, v)));

  const form = $('#profile'), f = form.elements;
  f.name.value = profile.display_name; f.motto.value = profile.motto; f.avatar.value = profile.avatar || '';
  f.home.value = profile.home_country || ''; f.colour.value = profile.colour; f.pattern.value = profile.pattern;

  const pictures = new Map();
  const picture = src => {
    if (!src) return null;
    if (!pictures.has(src)) pictures.set(src, new Promise(ok => { const i = new Image(); i.crossOrigin = 'anonymous'; i.referrerPolicy = 'no-referrer'; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; }));
    return pictures.get(src);
  };
  let turn = 0;
  const preview = async () => {
    const mine = ++turn, flag = f.avatar.value, shown = await picture(flag ? `/flags/${flag}.webp` : photo);
    if (mine === turn) await draw($('#card'), { name: f.name.value.trim() || 'Commander', motto: f.motto.value.trim(), colour: f.colour.value, pattern: f.pattern.value, country: nameOf[f.home.value], rankName: grade.name, picture: shown, isFlag: !!flag });
  };
  form.oninput = () => { say('Not saved yet.'); preview(); };
  form.onsubmit = async e => {
    e.preventDefault();
    const display_name = f.name.value.trim();
    if (display_name.length < 2) { say('Your name needs at least 2 characters.'); f.name.focus(); return; }
    $('#save').disabled = true;
    const { error } = await db.from('profiles').update({ display_name, motto: f.motto.value.trim(), avatar: f.avatar.value || null, colour: f.colour.value, pattern: f.pattern.value, home_country: f.home.value || null }).eq('id', user.id);
    $('#save').disabled = false;
    if (!error) remember();
    say(error ? 'Not saved. Check your connection and try again.' : 'Saved.');
  };
  // the front page starts the campaign with this country
  const remember = () => { f.home.value ? localStorage.setItem('redline-home', f.home.value) : localStorage.removeItem('redline-home'); };
  remember();
  $('#picture').onclick = () => $('#card').toBlob(blob => {
    const url = URL.createObjectURL(blob);
    el('a', { href: url, download: 'redline-card.png' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  /* ---------- the record ---------- */

  $('#rank').textContent = grade.next ? `${grade.name}. ${grade.next[0] - total} more province${grade.next[0] - total === 1 ? '' : 's'} to ${grade.next[1]}.` : `${grade.name}, the highest rank.`;
  $('#none').hidden = campaigns.length > 0;
  $('#fought').hidden = !campaigns.length;
  if (campaigns.length) {
    const best = campaigns.reduce((a, b) => (b.gained > a.gained ? b : a));
    const facts = [['Campaigns', campaigns.length], ['Provinces gained', total], ['Best campaign', `${nameOf[best.country]}, ${best.gained > 0 ? '+' : ''}${best.gained}`], ['Unions proclaimed', campaigns.filter(c => c.union_name).length]];
    $('#facts').append(...facts.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
    $('#rows').append(...campaigns.slice(0, 10).map(c => el('tr', {}, el('td', {}, el('img', { src: `/flags/${c.country}.webp`, alt: '', width: 28, height: 19 }), c.union_name || nameOf[c.country]), el('td', { textContent: (c.gained > 0 ? '+' : '') + c.gained }), el('td', { textContent: c.held }), el('td', { textContent: new Date(c.fought_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' }) }))));
  }

  /* ---------- ways to sign in ---------- */

  const byName = user.email?.endsWith(OWN);
  $('#since').textContent = `Joined ${day(profile.created_at)}. ${byName ? `Your username is ${user.email.slice(0, -OWN.length)}.` : `Your email address is ${user.email || 'not shared'}.`}`;
  const [{ data: ids }, on] = await Promise.all([db.auth.getUserIdentities(), fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } }).then(r => r.json()).catch(() => null)]);
  const linked = new Set((ids?.identities || []).map(i => i.provider));
  $('#ways').append(...Object.keys(NAMES).map(p => {
    const row = el('li', {}, el('b', { textContent: NAMES[p] }));
    if (linked.has(p)) row.append(el('span', { textContent: 'Connected' }));
    else if (on?.external[p]) row.append(el('button', { type: 'button', textContent: `Connect ${NAMES[p]}`, onclick: async () => {
      const { error } = await db.auth.linkIdentity({ provider: p, options: { redirectTo: location.origin + '/account' } });
      if (error) say(`${NAMES[p]} could not be connected. Try again.`, '#saidWays');
    } }));
    else row.append(el('span', { textContent: 'Not open yet' }));
    return row;
  }));
  if (back.has('error')) say('That account could not be connected. It may already belong to another player.', '#saidWays');
  $('#spare').hidden = !byName || linked.has('google') || linked.has('discord');
  $('#change').hidden = !byName;
  $('#change').onsubmit = async e => {
    e.preventDefault();
    const was = $('#old').value, now = $('#new').value;
    if (now.length < 8) { say('A password has at least 8 characters.', '#saidWays'); return; }
    const check = await db.auth.signInWithPassword({ email: user.email, password: was });
    const { error } = check.error ? check : await db.auth.updateUser({ password: now });
    if (!error) e.target.reset();
    say(!error ? 'Password changed.' : error.code === 'invalid_credentials' ? 'Your present password is not right.' : error.code === 'same_password' ? 'That is already your password.' : 'Not changed. Check your connection and try again.', '#saidWays');
  };

  const leave = async (scope = 'local') => { await db.auth.signOut({ scope }); localStorage.removeItem('redline-home'); location.replace('/'); };
  $('#signout').onclick = () => leave();
  $('#everywhere').onclick = () => leave('global');
  $('#delete').onclick = () => $('#sure').showModal();
  $('#sure').onclose = async () => {
    if ($('#sure').returnValue !== 'delete') return;
    const { error } = await db.rpc('delete_my_account');
    if (error) say('Your account was not deleted. Check your connection and try again.', '#saidWays');
    else await leave();
  };

  await preview();
  $('#loading').hidden = true;
  $('#dash').hidden = false;
}
