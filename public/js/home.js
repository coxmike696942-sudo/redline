import { WarMap, inflate, W, H } from './map.js';
import { Campaign, DAYS } from './campaign.js';

const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const narrow = matchMedia('(max-width: 760px)');

const json = async url => { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); };
const picture = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(src)); i.src = src; });

// province ids are stored as differences from the row above
async function loadIds() {
  const ids = new Uint16Array(await inflate('/data/ids.bin'));
  for (let i = W; i < W * H; i++) ids[i] += ids[i - W];
  return ids;
}

let world, ids, map, game = null;
const flagOf = c => `/flags/${world.countries[c][0]}.webp`;
const byName = s => world.countries.findIndex(c => c[1].toLowerCase() === s.trim().toLowerCase());
const provincesOf = (owners, c) => owners.reduce((a, o, i) => (o === c && world.provs[i] && a.push(i), a), []);

/* ---------- the map and the thirty days ---------- */

function inset() {
  map.inset = narrow.matches ? [0, 0, 0, 0] : [$('#orders').offsetWidth + $('#orders').offsetLeft, 52, 0, 0];
}
function home(ms = 0) {
  inset();
  map.fly(2300, 800, Math.max(map._least(), (map.w - map.inset[0]) / 2900), ms);
}

function paint() {
  const marks = new Map();
  game.owners.forEach((o, i) => {
    if (o < 0) return;
    if (o === game.me && game.start[i] !== game.me) marks.set(i, 255);
    else if (o !== game.me && game.start[i] === game.me) marks.set(i, 128);
  });
  const names = game.name ? [[game.me, game.name.name]] : null, colours = game.name ? [[game.me, game.name.color]] : null;
  map.show(game.owners, { own: game.me, marks, names, colours });
}

function panel(news) {
  const me = game.me, best = !game.over && game.best();
  $('#flag').src = flagOf(me);
  $('#nation').textContent = game.nation(me);
  $('#day').textContent = game.day;
  $('#held').textContent = game.count(me);
  const foes = [...game.wars].map(c => world.countries[c][1]);
  $('#foes').textContent = foes.length > 2 ? `${foes.length} nations` : foes.join(', ') || 'nobody';
  $('#bar').style.transform = `scaleX(${game.over ? 1 : (game.day - 1) / DAYS})`;
  $('#act').hidden = !best;
  if (best) {
    // the advised attack first, then the two likeliest others
    const others = game.targets().filter(t => t.i !== best.i).sort((a, b) => b.odds - a.odds).slice(0, 2);
    $('#choices').replaceChildren(...[best, ...others].map((t, k) => {
      const p = world.provs[t.i];
      return el('button', { type: 'button', className: k ? 'wide' : 'wide red', id: k ? '' : 'attack', textContent: `Attack ${p[5] || p[0]}, ${Math.round(t.odds * 100)}% to win`, onclick: () => strike(t.i) });
    }));
  }
  $('#log').hidden = game.log.length < 2;
  $('#entries').replaceChildren(...game.log.map((d, k) => el('li', {}, `Day ${game.log.length - k}. ${d.said.join(' ')}`)));
  const u = game.forms()[0];
  $('#union').hidden = !u && !game.name;
  $('#proclaim').hidden = !u || u.held < u.need || game.over;
  if (u) {
    $('#unionText').textContent = `${u.form.name}: you hold ${u.held} of ${u.need} provinces.`;
    $('#proclaim').textContent = `Proclaim ${u.form.name}`;
    $('#proclaim').onclick = () => { if (game.proclaim(u.form)) { paint(); panel(`${u.form.name} is proclaimed.`); map.frame(provincesOf(game.owners, me), 1200); } };
  } else if (game.name) $('#unionText').textContent = game.name.about;
  $('#save').hidden = !game.over;
  if (game.over) {
    const gained = game.count(me) - game.begun;
    const end = game.count(me) === 0 ? 'Your country has fallen.' : gained > 0 ? `Thirty days end with ${gained} provinces gained.` : gained < 0 ? `Thirty days end with ${-gained} provinces lost.` : 'Thirty days end where they began.';
    news = `${news} ${end}`;
    if (!game.kept) { game.kept = true; keepRecord(gained); }
  }
  $('#said').textContent = news;
}

// a finished campaign goes into the service record of a player who is signed in
async function keepRecord(gained) {
  const done = game, line = el('span', { textContent: '' });
  try {
    const { keep } = await import('./record.js');
    const kept = await keep({ country: world.countries[game.me][0], union_name: game.name?.name || null, gained, held: game.count(game.me) });
    if (kept) line.textContent = ' It is in your service record.';
    else line.append(' ', el('a', { href: '/signin', textContent: 'Sign in' }), ' to keep a record of your next one.');
  } catch { line.textContent = ' It could not be added to your service record.'; }
  if (game === done) $('#said').append(line);
}

function strike(i) {
  const me = game.me, from = world.provs[i][6].concat(world.provs[i][7]).find(n => game.owners[n] === me);
  const turn = game.attack(i);
  if (!turn) return;
  const at = n => [world.provs[n][2], world.provs[n][3]];
  map.arrows = [{ from: at(from), to: at(i), k: 0 }];
  for (const lost of turn.lost) {
    const n = world.provs[lost][6].find(x => game.owners[x] === game.owners[lost]);
    if (n) map.arrows.push({ from: at(n), to: at(lost), k: 0, blue: true });
  }
  $('#tip').hidden = true;
  paint(); panel(turn.said.join(' '));
  const [x, y] = map.toScreen(...at(i)), [l, t] = map.inset;
  if (x < l + 40 || x > map.w - 40 || y < t + 40 || y > map.h - 40) map.fly(...at(i), map.cam.z, 800);
}

// what the player learns about a country before taking it
function facts(c) {
  if (c < 0) return;
  const [, name, pop, gdp] = world.countries[c];
  const people = pop >= 1e6 ? `${+(pop / 1e6).toFixed(1)} million` : pop.toLocaleString('en');
  const n = provincesOf(world.provs.map(p => (p ? p[1] : -1)), c).length;
  $('#pickNote').textContent = `${name}: ${people} people, $${(gdp / 1000).toLocaleString('en', { maximumFractionDigits: 1 })} billion GDP, ${n} province${n === 1 ? '' : 's'}.`;
}

// take command of a union's richest member, with the union as the goal
function lead(f) {
  const members = f.members.map(code => world.countries.findIndex(c => c[0] === code)).filter(c => c >= 0);
  command(members.sort((a, b) => world.countries[b][3] - world.countries[a][3])[0], f);
  $('#top').scrollIntoView();
}

function command(c, goal = null) {
  game = new Campaign(world, c);
  game.goal = goal;
  document.body.classList.add('playing');
  $('#idle').hidden = true; $('#play').hidden = false;
  map.arrows = []; map.wheel = true;
  paint(); panel('Your orders decide the day. Attack, and your enemies answer.');
  inset();
  map.frame(provincesOf(game.owners, c), 1400, 4);
  $('#nation').focus({ preventScroll: true });
}

function quit() {
  game = null;
  document.body.classList.remove('playing');
  $('#play').hidden = true; $('#idle').hidden = false;
  map.arrows = []; map.wheel = false;
  map.show(world.provs.map(p => (p ? p[1] : -1)));
  home(1200);
}

function tip(id, x, y) {
  const box = $('#tip'), p = id && world.provs[id];
  if (!p) { box.hidden = true; return; }
  const owner = game ? game.owners[id] : p[1];
  let line = game ? game.nation(owner) : world.countries[owner][1];
  if (game && !game.over && game.canReach(id)) line += `. Attack: ${Math.round(game.odds(id) * 100)}% to win${game.bySea(id) ? ', across the sea' : ''}.`;
  box.replaceChildren(el('b', { textContent: p[5] && p[5] !== p[0] ? `${p[0]} (${p[5]})` : p[0] }), line);
  box.hidden = false;
  box.style.left = Math.min(x + 16, map.w - box.offsetWidth - 8) + 'px';
  box.style.top = Math.min(y + 16, map.h - box.offsetHeight - 8) + 'px';
}

function pick(id, x, y) {
  if (!id || !world.provs[id]) return;
  if (!game) {
    $('#who').value = world.countries[world.provs[id][1]][1];
    facts(world.provs[id][1]);
  } else if (!game.over && game.canReach(id)) strike(id);
  else tip(id, x, y);
}

async function startMap() {
  const relief = picture('/img/relief.webp');
  [world, ids] = await Promise.all([json('/data/world.json'), loadIds()]);
  drawUnions();
  await Promise.all([document.fonts.load('20px Marcellus'), document.fonts.load('600 14px "Barlow Condensed"')]);
  map = new WarMap($('#map'), $('#sheet'), world, ids, await relief);
  map.on('hover', tip).on('pick', pick).on('lost', () => { $('#loading').hidden = false; $('#loading').textContent = 'The map was lost by the graphics card. Reload the page.'; });
  home();
  $('#loading').hidden = true;
  document.body.classList.add('ready');
  for (const c of world.countries.map(c => c[1]).sort()) $('#names').append(el('option', { value: c }));
  $('#pick button').disabled = false;
  $('#pick').onsubmit = e => {
    e.preventDefault();
    const c = byName($('#who').value);
    if (c < 0) { $('#pickNote').textContent = 'No country by that name. Choose one from the list or click the map.'; return; }
    command(c);
  };
  $('#who').onfocus = e => e.target.select();
  $('#who').oninput = e => facts(byName(e.target.value));
  const favourite = world.countries.find(c => c[0] === localStorage.getItem('redline-home'));
  if (favourite) $('#who').value = favourite[1];
  facts(byName($('#who').value));
  $('#lead').disabled = false;
  $('#quit').onclick = quit;
  $('#save').onclick = () => el('a', { href: map.picture().toDataURL('image/png'), download: 'redline-campaign.png' }).click();
  for (const b of document.querySelectorAll('[data-zoom]')) b.onclick = () => map.zoomBy(+b.dataset.zoom, map.inset[0] + (map.w - map.inset[0]) / 2, map.h / 2, 300);
  new IntersectionObserver(([e]) => map.sleep(!e.isIntersecting)).observe($('#top'));
  let wide = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== wide) { wide = innerWidth; inset(); if (!game) home(); } });
}

/* ---------- unions ---------- */

const MODS = { tax: 'tax income', factory: 'factory output', research: 'research', stability: 'stability', morale: 'morale', exports: 'export income', sea: 'naval strength', manpower: 'manpower', resources: 'raw resources', atk: 'attack', def: 'defence', air: 'air strength', speed: 'march speed', consumption: 'consumer goods use', fuel: 'fuel use', build_speed: 'construction speed', build_cost: 'construction cost', upkeep: 'army upkeep', training: 'training time', justify: 'justification time', readiness: 'readiness gain', recovery: 'recovery' };
const POINTS = new Set(['stability', 'morale']);
const modText = mods => mods.map(([fx, days]) => Object.entries(fx).map(([k, v]) => {
  const n = POINTS.has(k) ? v : Math.round(v * 100);
  return `${n > 0 ? '+' : ''}${n}${POINTS.has(k) ? '' : '%'} ${MODS[k] || k.replace(/_/g, ' ')}`;
}).join(', ') + (days ? ` for ${Math.round(days / 365)} years` : '')).join('. ');

function unionPicture(f) {
  const cv = $('#unionMap'), g = cv.getContext('2d'), w = cv.width, h = cv.height;
  const members = new Set(f.members.map(code => world.countries.findIndex(c => c[0] === code)));
  const pts = world.provs.filter(p => p && members.has(p[1]));
  const span = k => { const v = pts.map(p => p[k]).sort((a, b) => a - b), cut = v.length > 12 ? Math.floor(v.length * .04) : 0; return [v[cut], v[v.length - 1 - cut]]; };
  const [x0, x1] = span(2), [y0, y1] = span(3);
  const step = Math.max((x1 - x0 + 140) / w, (y1 - y0 + 140) / h), left = (x0 + x1) / 2 - w / 2 * step, top = (y0 + y1) / 2 - h / 2 * step;
  const own = (x, y) => {
    const a = Math.floor(left + x * step), b = Math.floor(top + y * step);
    if (b < 0 || b >= H) return -1;
    const p = world.provs[ids[b * W + ((a % W) + W) % W]];
    return p ? p[1] : -1;
  };
  const rgb = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
  const tone = rgb(f.color).map(v => v * .7 + 70), out = g.createImageData(w, h);
  let above = new Int16Array(w);
  for (let y = 0; y < h; y++) {
    const row = new Int16Array(w);
    for (let x = 0; x < w; x++) {
      const o = row[x] = own(x, y), edge = y && x && (o !== row[x - 1] || o !== above[x]);
      const inside = members.has(o);
      let c = o < 0 ? [170, 207, 214] : inside ? tone : [221, 228, 210];
      if (edge) c = inside || members.has(row[x - 1]) || members.has(above[x]) ? [22, 34, 43] : [125, 138, 140];
      out.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
    }
    above = row;
  }
  g.putImageData(out, 0, 0);
}

function showUnion(f) {
  unionPicture(f);
  $('#lead').textContent = `Lead ${f.name}`;
  $('#lead').onclick = () => lead(f);
  $('#uName').textContent = f.name;
  $('#uAbout').textContent = f.about;
  $('#uMods').textContent = modText(f.mods);
  $('#uMembers').replaceChildren(...f.members.map(code => {
    const c = world.countries.find(n => n[0] === code);
    return el('li', {}, el('img', { src: `/flags/${code}.webp`, alt: '' }), c ? c[1] : code);
  }));
  for (const b of $('#unionList').querySelectorAll('button')) b.ariaPressed = b.textContent === f.name;
}

function drawUnions() {
  $('#unionList').replaceChildren(...world.forms.map(f => el('li', {}, el('button', { type: 'button', textContent: f.name, onclick: () => showUnion(f) }))));
  showUnion(world.forms.find(f => f.id === 'korea') || world.forms[0]);
}

/* ---------- arsenal ---------- */

const CAMPS = { usa: 'United States', britain: 'Britain', france: 'France', germany: 'Germany', south_europe: 'Southern Europe', nordic: 'Nordic', russia: 'Russia', east_europe: 'Eastern Europe', china: 'China', japan: 'Japan', korea: 'Korea', southeast_asia: 'Southeast Asia', south_asia: 'South Asia', middle_east: 'Middle East', israel: 'Israel', africa: 'Africa', latin: 'Latin America' };

function arsenal() {
  let viewer, kind = 'armor', model = 'armor_germany';
  const camp = $('#camp'), note = $('#modelNote');
  camp.append(...Object.entries(CAMPS).map(([value, textContent]) => el('option', { value, textContent })));
  camp.value = 'germany';
  const load = async () => {
    for (const b of $('#kinds').children) b.ariaPressed = model === `${b.dataset.kind}_${camp.value}`;
    for (const b of $('#others').children) b.ariaPressed = model === b.dataset.model;
    if (!viewer) return;
    const want = model;
    note.textContent = 'Fetching the model…';
    try { await viewer.show(want); if (want === model) note.textContent = ''; }
    catch { note.textContent = 'That model did not arrive. Press its button to try again.'; }
  };
  for (const b of $('#kinds').children) b.onclick = () => { kind = b.dataset.kind; model = `${kind}_${camp.value}`; load(); };
  for (const b of $('#others').children) b.onclick = () => { model = b.dataset.model; load(); };
  camp.onchange = () => { model = `${kind}_${camp.value}`; load(); };
  $('#model').onkeydown = e => { const by = { ArrowLeft: -.3, ArrowRight: .3 }[e.key]; if (by && viewer) { e.preventDefault(); viewer.turn(by); } };
  const near = new IntersectionObserver(async ([e]) => {
    if (!e.isIntersecting) return;
    near.disconnect();
    try { const { Viewer } = await import('./viewer.js'); viewer = new Viewer($('#model')); load(); }
    catch (err) { console.warn(err); note.textContent = '3D drawing is not available in this browser.'; }
  }, { rootMargin: '400px' });
  near.observe($('#arsenal'));
}

/* ---------- dispatches ---------- */

const WORDS = { stab: 'stability', stability: 'stability', tired: 'war weariness', xp: 'army experience', consumer: 'consumer goods', motors: 'motor parts', research: 'research', ...MODS, armor_atk: 'armour attack' };

// the same wording the game uses for a choice's price and reward
function effects(text) {
  return (text || '').split(' ').filter(Boolean).map(token => {
    if (token.startsWith('next=')) return 'the story continues';
    const m = token.match(/^([a-z_]+)([+-]\d+)(?:\/(\d+))?$/);
    if (!m) return '';
    const [, key, v, days] = m, sign = v > 0 ? '+' : '';
    if (days) return `${sign}${+v}${['stability', 'morale'].includes(key) ? '' : '%'} ${WORDS[key] || key} for ${days} days`;
    if (key === 'money') return `${+v > 0 ? 'gain' : 'pay'} ${Math.abs(v)} days of national income`;
    return `${sign}${+v} ${WORDS[key] || key}`;
  }).filter(Boolean).join(', ') || 'no effect';
}

async function dispatches() {
  let events;
  try { events = await json('/data/events.json'); }
  catch { $('#evTitle').textContent = 'The wire is down.'; $('#evBody').textContent = 'Reload the page to fetch the dispatches.'; return; }
  const home = ['Berlin', 'Hamburg', 'Germany'];
  let at = Math.floor(Math.random() * events.length);
  const next = () => {
    const [desk, title, body, choices] = events[at++ % events.length];
    const [capital, city, country] = game ? [world.provs[world.countries[game.me][6]]?.[5] || 'the capital', world.provs[world.countries[game.me][6]]?.[0] || 'the second city', world.countries[game.me][1]] : home;
    const fill = s => { const t = s.replace(/\{capital\}/g, capital).replace(/\{city\}/g, city).replace(/\{(country|nation|us)\}/g, country); return t[0].toUpperCase() + t.slice(1); };
    $('#evFrom').textContent = `To the government of ${country}, ${desk} desk`;
    $('#evTitle').textContent = fill(title);
    $('#evBody').textContent = fill(body);
    $('#evResult').textContent = '';
    $('#evNext').hidden = true;
    $('#evChoices').replaceChildren(...choices.map(([label, fx]) => el('button', { type: 'button', textContent: fill(label), onclick: e => {
      for (const b of $('#evChoices').children) { b.disabled = true; b.ariaPressed = b === e.target; }
      $('#evResult').textContent = effects(fx) + '.';
      $('#evNext').hidden = false;
    } })));
  };
  $('#evNext').onclick = next;
  next();
}

/* ---------- screens from the game ---------- */

function folders() {
  const buttons = [...$('#folders').children];
  for (const b of buttons) b.onclick = () => {
    for (const other of buttons) other.ariaPressed = other === b;
    const src = `/img/game-${b.dataset.view}.webp`;
    $('#view').src = $('#viewLink').href = src;
    $('#view').alt = `${b.textContent}, a screen from Redline`;
    $('#viewText').textContent = b.dataset.text;
  };
}

folders();
arsenal();
dispatches();
startMap().catch(err => {
  console.error(err);
  $('#loading').textContent = /WebGL/.test(err.message) ? 'This browser cannot draw the map (no WebGL 2). The rest of the page still works.' : 'The map did not load. Check your connection and reload the page.';
});
