import { db, el, OWN, NAMES, enter, openProviders, useAnother } from './session.js';
import { COLOURS, PATTERNS, draw, rank } from './card.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { pictureChooser, switches, twoStep } from './parts.js';

const $ = s => document.querySelector(s);
const say = (text, where = '#said') => { $(where).textContent = text; };
const day = date => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const back = new URLSearchParams(location.search + '&' + location.hash.slice(1));

enter('account').then(({ user, profile }) => {
  if (location.search || /error|token/.test(location.hash)) history.replaceState(null, '', '/account');
  return start(user, profile);
}).catch(e => { console.error(e); $('#loading').textContent = 'Your account didn’t load. Check your connection and reload the page.'; });

async function start(user, profile) {
  // the database only ever returns this person's own rows
  const [countries, fought, games] = await Promise.all([
    fetch('/data/countries.json').then(r => r.json()),
    db.from('campaigns').select('country, union_name, gained, held, fought_at').order('fought_at', { ascending: false }),
    db.from('game_devices').select('id, created_at, seen_at').order('seen_at', { ascending: false }),
  ]);
  if (fought.error || games.error) throw fought.error || games.error;
  const campaigns = fought.data, nameOf = Object.fromEntries(countries);
  const total = campaigns.reduce((sum, c) => sum + Math.max(0, c.gained), 0), grade = rank(total);
  const save = change => db.from('profiles').update(change).eq('id', user.id).then(r => r.error);

  /* ---------- the card ---------- */

  $('#home').append(new Option('None', ''), ...countries.map(([code, name]) => new Option(name, code)));
  const choice = (group, value, label, colour) => {
    const input = el('input', { type: 'radio', name: group, value }), look = el('span', { textContent: colour ? '' : label });
    if (colour) { look.style.background = colour; input.ariaLabel = label; }
    return el('label', { title: label }, input, look);
  };
  $('#colours').append(...Object.entries(COLOURS).map(([k, v]) => choice('colour', k, k[0].toUpperCase() + k.slice(1), v)));
  $('#patterns').append(...Object.entries(PATTERNS).map(([k, v]) => choice('pattern', k, v)));

  const form = $('#profile'), f = form.elements;
  f.name.value = profile.display_name; f.motto.value = profile.motto; $('#handle').value = profile.username;
  f.home.value = profile.home_country || ''; f.colour.value = profile.colour; f.pattern.value = profile.pattern;

  const pictures = new Map();
  const picture = src => {
    if (!src) return null;
    if (!pictures.has(src)) pictures.set(src, new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; }));
    return pictures.get(src);
  };
  let turn = 0;
  const preview = async () => {
    const mine = ++turn, shown = await picture(profile.picture || (profile.avatar && `/flags/${profile.avatar}.webp`));
    if (mine === turn) await draw($('#card'), { name: f.name.value.trim() || 'Commander', motto: f.motto.value.trim(), colour: f.colour.value, pattern: f.pattern.value, country: nameOf[f.home.value], rankName: grade.name, picture: shown, isFlag: !profile.picture });
  };
  const changed = () => { say('Not saved yet.'); preview(); };
  form.oninput = changed;
  pictureChooser($('#picture'), profile, user.user_metadata.avatar_url, countries, changed);
  form.onsubmit = async e => {
    e.preventDefault();
    const display_name = f.name.value.trim();
    if (display_name.length < 2) { say('Your name needs at least 2 characters.'); f.name.focus(); return; }
    $('#save').disabled = true;
    const error = await save({ display_name, motto: f.motto.value.trim(), picture: profile.picture, avatar: profile.avatar, colour: f.colour.value, pattern: f.pattern.value, home_country: f.home.value || null });
    $('#save').disabled = false;
    if (!error) remember();
    say(error ? 'That didn’t save. Check your connection and try again.' : 'Saved.');
  };
  // the front page starts the campaign with this country
  const remember = () => { f.home.value ? localStorage.setItem('redline-home', f.home.value) : localStorage.removeItem('redline-home'); };
  remember();
  $('#save-card').onclick = () => $('#card').toBlob(blob => {
    const url = URL.createObjectURL(blob);
    el('a', { href: url, download: 'redline-card.png' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  /* ---------- the record ---------- */

  $('#rank').textContent = grade.next ? `You’re a ${grade.name}. Take ${grade.next[0] - total} more province${grade.next[0] - total === 1 ? '' : 's'} to make ${grade.next[1]}.` : `You’re a ${grade.name}. There’s nothing above that.`;
  $('#none').hidden = campaigns.length > 0;
  $('#fought').hidden = !campaigns.length;
  if (campaigns.length) {
    const best = campaigns.reduce((a, b) => (b.gained > a.gained ? b : a));
    const facts = [['Campaigns', campaigns.length], ['Provinces gained', total], ['Best campaign', `${nameOf[best.country]}, ${best.gained > 0 ? '+' : ''}${best.gained}`], ['Unions declared', campaigns.filter(c => c.union_name).length]];
    $('#facts').append(...facts.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
    $('#rows').append(...campaigns.slice(0, 10).map(c => el('tr', {}, el('td', {}, el('img', { src: `/flags/${c.country}.webp`, alt: '', width: 28, height: 19 }), c.union_name || nameOf[c.country]), el('td', { textContent: (c.gained > 0 ? '+' : '') + c.gained }), el('td', { textContent: c.held }), el('td', { textContent: new Date(c.fought_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' }) }))));
  }

  /* ---------- privacy ---------- */

  const page = () => { $('#pageLink').hidden = !profile.public_page; $('#pageHref').href = $('#pageHref').textContent = `${location.origin}/player?name=${profile.username}`; };
  page();
  switches($('#switches'), profile, async (key, input) => {
    const error = await save({ [key]: profile[key] });
    if (error) input.checked = profile[key] = !profile[key];
    say(error ? 'That didn’t save. Check your connection and try again.' : 'Saved.', '#saidPrivacy'); page();
  });
  const block = async names => {
    const error = await save({ blocked: names });
    if (error) say('That didn’t save. Check your connection and try again.', '#saidPrivacy'); else { profile.blocked = names; say('Saved.', '#saidPrivacy'); }
    blocked();
  };
  const blocked = () => $('#blocked').replaceChildren(...profile.blocked.map(n => el('li', {}, el('b', { textContent: '@' + n }), el('button', { type: 'button', className: 'link', textContent: 'Unblock', onclick: () => block(profile.blocked.filter(x => x !== n)) }))));
  blocked();
  $('#block').onsubmit = async e => {
    e.preventDefault();
    const n = $('#blockName').value.trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(n)) { say('Type their username. It’s the one with the @ in front.', '#saidPrivacy'); return; }
    if (n === profile.username) { say('That’s you.', '#saidPrivacy'); return; }
    if (!profile.blocked.includes(n)) await block([...profile.blocked, n]);
    $('#blockName').value = '';
  };

  /* ---------- signing in ---------- */

  const byName = user.email?.endsWith(OWN);
  $('#since').textContent = `You joined on ${day(profile.created_at)}. ${byName ? `You sign in as ${profile.username}.` : `Your email address is ${user.email || 'not shared with us'}.`}`;
  await twoStep($('#twostep'));
  const [{ data: ids }, on] = await Promise.all([db.auth.getUserIdentities(), openProviders().catch(() => null)]);
  const linked = new Set((ids?.identities || []).map(i => i.provider));
  $('#ways').append(...Object.keys(NAMES).map(p => {
    const row = el('li', {}, el('b', { textContent: NAMES[p] }));
    if (linked.has(p)) row.append(el('span', { textContent: 'Connected' }));
    else if (on?.[p]) row.append(el('button', { type: 'button', className: 'link', textContent: `Connect ${NAMES[p]}`, onclick: async () => {
      const { error } = await db.auth.linkIdentity({ provider: p, options: { redirectTo: location.origin + '/account' } });
      if (error) say(`${NAMES[p]} couldn’t be connected. Try again.`, '#saidWays');
    } }));
    else row.append(el('span', { textContent: 'Not open yet' }));
    return row;
  }));
  if (back.has('error')) say('That account couldn’t be connected. Another player may already be using it.', '#saidWays');
  $('#spare').hidden = !byName || linked.has('google') || linked.has('discord');
  $('#change').hidden = !byName;
  $('#change').onsubmit = async e => {
    e.preventDefault();
    const was = $('#old').value, now = $('#new').value;
    if (now.length < 8) { say('Your new password needs at least 8 characters.', '#saidWays'); return; }
    // checked on the side, so that this session keeps its second step
    const check = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ email: user.email, password: was }) }).catch(() => null);
    const { error } = !check ? { error: {} } : !check.ok ? { error: { code: check.status === 429 ? 'slow' : 'invalid_credentials' } } : await db.auth.updateUser({ password: now });
    if (!error) e.target.reset();
    say(!error ? 'Password changed.' : error.code === 'invalid_credentials' ? 'That’s not the password you have now.' : error.code === 'same_password' ? 'That’s already your password.' : 'That didn’t work. Check your connection and try again.', '#saidWays');
  };

  /* ---------- games signed in, and leaving ---------- */

  let list = games.data;
  const ago = d => { const n = Math.floor((Date.now() - new Date(d)) / 864e5); return n < 1 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };
  const devices = () => $('#devices').replaceChildren(...(list.length ? list.map(g => el('li', {}, el('span', {}, el('b', { textContent: 'Redline for Windows' }), el('br'), `Signed in ${day(g.created_at)}, last used ${ago(g.seen_at)}`), el('button', { type: 'button', className: 'link', textContent: 'Sign it out', onclick: async () => {
    const { error } = await db.from('game_devices').delete().eq('id', g.id);
    if (error) say('That didn’t work. Check your connection and try again.', '#saidGames'); else { list = list.filter(x => x !== g); devices(); }
  } }))) : [el('li', { textContent: 'None yet.' })]));
  devices();

  const leave = async (scope = 'local') => { await db.auth.signOut({ scope }); localStorage.removeItem('redline-home'); location.replace('/'); };
  $('#signout').onclick = () => leave();
  $('#switch').onclick = useAnother;
  $('#everywhere').onclick = async () => {
    const { error } = list.length ? await db.from('game_devices').delete().in('id', list.map(g => g.id)) : {};
    if (error) say('That didn’t work. Check your connection and try again.', '#saidLeave'); else await leave('global');
  };
  $('#delete').onclick = () => $('#sure').showModal();
  $('#sure').onclose = async () => {
    if ($('#sure').returnValue !== 'delete') return;
    const { error } = await db.rpc('delete_my_account');
    if (error) say('Your account wasn’t deleted. Check your connection and try again.', '#saidLeave');
    else await leave();
  };

  await preview();
  $('#loading').hidden = true;
  $('#dash').hidden = false;
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
