import { WarMap, inflate, W, H } from './map.js';
import { Campaign, DAYS } from './campaign.js';
import { Globe } from './globe.js';
import { again, calm, clamp, ease, pins, part, scene, year } from './motion.js';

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

let world, ids, relief, map, globe, game = null, chosen = 0, armoury;
const flagOf = c => `/flags/${world.countries[c][0]}.webp`;
const byName = s => world.countries.findIndex(c => c[1].toLowerCase() === s.trim().toLowerCase());
const provincesOf = (owners, c) => owners.reduce((a, o, i) => (o === c && world.provs[i] && a.push(i), a), []);

/* ---------- the map and the thirty days ---------- */

function inset() {
  map.inset = narrow.matches ? [0, 0, 0, 0] : [$('#orders').offsetWidth + $('#orders').offsetLeft, 52, 0, 0];
}
function home(ms = 0) {
  inset();
  map.frame(provincesOf(map.owners, chosen), ms, 2.2);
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
  $('#dayNow').textContent = game.day;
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
      return el('button', { type: 'button', className: k ? 'btn line wide' : 'btn red wide', id: k ? '' : 'attack', textContent: `Attack ${p[5] || p[0]} (${Math.round(t.odds * 100)}%)`, onclick: () => strike(t.i) });
    }));
  }
  $('#log').hidden = game.log.length < 2;
  $('#entries').replaceChildren(...game.log.map((d, k) => el('li', {}, `Day ${game.log.length - k}. ${d.said.join(' ')}`)));
  const u = game.forms()[0];
  $('#union').hidden = !u && !game.name;
  $('#proclaim').hidden = !u || u.held < u.need || game.over;
  if (u) {
    $('#unionText').textContent = `${u.form.name}: you have ${u.held} of the ${u.need} provinces it needs.`;
    $('#proclaim').textContent = `Declare ${u.form.name}`;
    $('#proclaim').onclick = () => { if (game.proclaim(u.form)) { paint(); panel(`You are now ${u.form.name}.`); map.frame(provincesOf(game.owners, me), 1200); } };
  } else if (game.name) $('#unionText').textContent = game.name.about;
  $('#save').hidden = !game.over;
  if (game.over) {
    const gained = game.count(me) - game.begun;
    const end = game.count(me) === 0 ? 'That’s it. Your country is gone.' : gained > 0 ? `Thirty days are up, and you’re ${gained} province${gained === 1 ? '' : 's'} bigger.` : gained < 0 ? `Thirty days are up, and you’re ${-gained} province${gained === -1 ? '' : 's'} smaller.` : 'Thirty days are up, and you’re right back where you started.';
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
    if (kept === 'off') line.textContent = '';
    else if (kept) line.textContent = ' It’s in your record.';
    else line.append(' ', el('a', { href: '/signin', textContent: 'Sign in' }), ' and the next one goes in your record.');
  } catch { line.textContent = ' It couldn’t be added to your record.'; }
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

// take command of a union's richest member, with the union as the goal
function lead(f) {
  const members = f.members.map(code => world.countries.findIndex(c => c[0] === code)).filter(c => c >= 0);
  command(members.sort((a, b) => world.countries[b][3] - world.countries[a][3])[0], f);
  $('#try').scrollIntoView();
}

function command(c, goal = null) {
  game = new Campaign(world, c);
  game.goal = goal;
  document.body.classList.add('playing');
  $('#idle').hidden = true; $('#play').hidden = false;
  map.arrows = []; map.wheel = true;
  paint(); panel('Every attack uses up a day. Whoever you’re fighting gets a turn too.');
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
  if (game && !game.over && game.canReach(id)) line += `. ${Math.round(game.odds(id) * 100)}% chance if you attack${game.bySea(id) ? ' by sea' : ''}.`;
  box.replaceChildren(el('b', { textContent: p[5] && p[5] !== p[0] ? `${p[0]} (${p[5]})` : p[0] }), line);
  box.hidden = false;
  box.style.left = Math.min(x + 16, map.w - box.offsetWidth - 8) + 'px';
  box.style.top = Math.min(y + 16, map.h - box.offsetHeight - 8) + 'px';
}

function pick(id, x, y) {
  if (!id || !world.provs[id]) return;
  if (!game) {
    choose(world.provs[id][1]);
  } else if (!game.over && game.canReach(id)) strike(id);
  else tip(id, x, y);
}

async function startMap() {
  await Promise.all([document.fonts.load('20px Marcellus'), document.fonts.load('600 14px "Barlow Condensed"')]);
  map = new WarMap($('#map'), $('#sheet'), world, ids, relief);
  map.on('hover', tip).on('pick', pick).on('lost', () => { $('#loading').hidden = false; $('#loading').textContent = 'Your graphics card dropped the map. Reload the page to get it back.'; });
  map.wheel = false;
  mark(); home();
  $('#loading').hidden = true;
  document.body.classList.add('ready');
  $('#begin').disabled = false;
  $('#begin').onclick = () => command(chosen);
  $('#quit').onclick = quit;
  $('#save').onclick = () => el('a', { href: map.picture().toDataURL('image/png'), download: 'redline-campaign.png' }).click();
  for (const b of document.querySelectorAll('[data-zoom]')) b.onclick = () => map.zoomBy(+b.dataset.zoom, map.inset[0] + (map.w - map.inset[0]) / 2, map.h / 2, 300);
  new IntersectionObserver(([e]) => map.sleep(!e.isIntersecting)).observe($('#try'));
  let wide = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== wide) { wide = innerWidth; inset(); if (!game) home(); } });
}
const mark = () => map.show(world.provs.map(p => (p ? p[1] : -1)), { own: chosen });
const near = (what, start, margin = '700px') => new Promise((ok, no) => {
  const watch = new IntersectionObserver(([e]) => { if (e.isIntersecting) { watch.disconnect(); Promise.resolve().then(start).then(ok, no); } }, { rootMargin: margin });
  watch.observe($(what));
});

/* ---------- your country: chosen on the globe, told about in the rest of the page ---------- */

const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen'];
const THE = new Set(['USA', 'GBR', 'NLD', 'PHL', 'ARE', 'BHS', 'GMB', 'MDV', 'SLB', 'COM', 'SYC', 'CAF', 'COD', 'COG', 'DOM', 'CZE', 'MHL', 'FLK', 'FRO', 'CYM', 'VGB', 'VIR', 'TCA', 'MNP', 'COK', 'ALD']);
const called = c => (THE.has(world.countries[c][0]) && !/^The /.test(world.countries[c][1]) ? 'the ' : '') + world.countries[c][1];
const people = n => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} billion` : n >= 1e6 ? `${n >= 1e7 ? Math.round(n / 1e6) : +(n / 1e6).toFixed(1)} million` : n.toLocaleString('en'));
const money = n => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)} trillion` : n >= 1e3 ? `$${n >= 1e4 ? Math.round(n / 1e3) : (n / 1e3).toFixed(1)} billion` : `$${n} million`);
const borders = c => { const out = new Map(); world.provs.forEach(p => { if (p && p[1] === c) for (const n of p[6]) { const o = world.provs[n]?.[1]; if (o !== undefined && o !== c) out.set(o, (out.get(o) || 0) + 1); } }); return [...out].sort((a, b) => b[1] - a[1]).map(([o]) => o); };

function choose(c, turn = true) {
  chosen = c;
  const [code, name, pop, gdp, , , capital] = world.countries[c], us = called(c), n = provincesOf(world.provs.map(p => (p ? p[1] : -1)), c).length, next = borders(c), seat = world.provs[capital]?.[5];
  document.body.dataset.country = code;
  globe?.choose(c, turn);
  if (map && !game) { mark(); home(1200); }
  if (document.activeElement !== $('#who')) $('#who').value = name;
  $('#findNote').textContent = `${people(pop)} people. ${next.length ? `${COUNT[next.length] || next.length} neighbour${next.length === 1 ? '' : 's'}.` : 'Sea on every side.'}`;
  $('#bigFlag').src = flagOf(c);
  $('#seats img').src = flagOf(c);
  $('#yourTitle').textContent = `So, you’re running ${us}.`;
  $('#yourFacts').textContent = `${people(pop)} people live there, in ${n === 1 ? 'a single province' : n + ' provinces'}, and between them they make ${money(gdp)} a year.${seat ? ` Your capital is ${seat}${seat.endsWith('.') ? '' : '.'} Lose it along with most of your people, and it’s over.` : ''}`;
  $('#yourBorders').textContent = !next.length ? 'You don’t share a land border with anyone. Whoever wants your land has to cross the water to get it, and so do you.'
    : next.length === 1 ? `You only have one neighbour, ${called(next[0])}. Try to stay on good terms, or get in first.`
    : `${COUNT[next.length] || next.length} countries touch yours. Some will want to trade. Others are waiting for your army to be busy somewhere else.`;
  $('#next').replaceChildren(...next.map(o => el('li', {}, el('button', { type: 'button', title: `Run ${called(o)} instead`, onclick: () => choose(o) }, el('img', { src: flagOf(o), alt: '', width: 30, height: 20 }), world.countries[o][1]))));
  $('#begin').textContent = `Start as ${us}`;
  spot = land($('#shape'), new Set([c]), { fill: '#ff4632' });
  if (landed) { cut($('#shape')); cut($('#bigFlag'), 450); }
  again();
  $('#shape').setAttribute('aria-label', `The shape of ${us}`);
  const mine = world.forms.filter(f => f.members.includes(code));
  $('#unionNote').textContent = mine.length ? `There’s one here for ${us}: ${mine.map(f => f.name).join(' or ')}. Take all the land it needs and you can declare it, and your name on the map changes for good.` : 'Take all the land one of these needs and you can declare it. Your name on the map changes for good.';
  if (mine[0]) showUnion(mine[0]);
  armoury?.(code);
}

const rgb = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));

// some countries cut out of the map, with a thick red border and the land around them in shadow
function land(cv, members, { fill }) {
  const k = Math.min(devicePixelRatio || 1, 1.5);
  if (cv.id === 'shape') { cv.width = Math.max(300, cv.offsetWidth * k); cv.height = Math.max(300, cv.offsetHeight * k); }
  const w = cv.width, h = cv.height, g = cv.getContext('2d', { willReadFrequently: true }), list = world.provs.filter(p => p && members.has(p[1]));
  let mid = list.reduce((a, p) => a + p[2] * (p[4] || 1), 0) / list.reduce((a, p) => a + (p[4] || 1), 0);
  const turn = p => p[2] - Math.round((p[2] - mid) / W) * W;       // countries that cross the date line
  // the picture is framed on the part where most people live, not on islands an ocean away
  const parts = [], todo = new Set(list.map(p => world.provs.indexOf(p)));
  while (todo.size) { const [one] = todo, part = [one]; todo.delete(one); for (const i of part) for (const n of [...world.provs[i][6], ...world.provs[i][7]]) if (todo.has(n) && Math.abs(turn(world.provs[n]) - turn(world.provs[i])) < 400) { todo.delete(n); part.push(n); } parts.push(part); }
  const heads = part => part.reduce((a, i) => a + (world.provs[i][4] || 1), 0);
  const inside = new Set(parts.sort((a, b) => heads(b) - heads(a))[0]);
  // where the land is: every eighth pixel is enough to find it
  let xs = [], ys = [];
  const reach = members.size > 1 ? 900 : 1100;
  let cy = list.reduce((a, p) => a + p[3] * (p[4] || 1), 0) / list.reduce((a, p) => a + (p[4] || 1), 0);
  if (parts.length > 1) { const main = [...inside].map(i => world.provs[i]), n = heads([...inside]), x0 = main[0][2]; mid = main.reduce((a, p) => a + (p[2] - Math.round((p[2] - x0) / W) * W) * (p[4] || 1), 0) / n; cy = main.reduce((a, p) => a + p[3] * (p[4] || 1), 0) / n; }
  const step0 = members.size === 1 && list.length < 3 ? 1 : 4, r0 = step0 === 1 ? 120 : reach;
  for (let y = Math.max(0, Math.floor(cy - r0)); y < Math.min(H, cy + r0); y += step0) for (let x = Math.floor(mid - r0); x < mid + r0; x += step0) if (inside.has(ids[y * W + ((x % W) + W) % W])) { xs.push(x); ys.push(y); }
  if (!xs.length) { xs = list.map(turn); ys = list.map(p => p[3]); }
  xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
  const c = Math.floor(xs.length * .004), x0 = xs[c], x1 = xs[xs.length - 1 - c], y0 = ys[c], y1 = ys[ys.length - 1 - c];
  const s = Math.max((x1 - x0) / (w * .8), (y1 - y0) / (h * .8), .03), left = (x0 + x1) / 2 - w / 2 * s, top = (y0 + y1) / 2 - h / 2 * s;
  const at = (x, y) => { const b = Math.floor(top + y * s), a = Math.floor(left + x * s); return b < 0 || b >= H ? 0 : ids[b * W + ((a % W) + W) % W]; };
  // relief from the browser's own scaling; coasts and borders from a blurred mask cut at one half
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high';
  for (const o of [-W, 0, W]) g.drawImage(relief, (o - left) / s, -top / s, W / s, H / s);
  const out = g.getImageData(0, 0, w, h), d = out.data, tone = rgb(fill), ink = [13, 11, 11];
  const own = new Float32Array(w * h), dry = new Float32Array(w * h), any = new Uint16Array(w * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const n = any[i] = at(x, y), p = n && world.provs[n]; if (p) { dry[i] = 1; if (members.has(p[1])) own[i] = 1; } }
  const r = Math.max(1, Math.round(.55 / s)), mine = blur(own, w, h, r), firm = blur(dry, w, h, r), sharp = 1.1 * r + .6;
  const cut = v => Math.min(1, Math.max(0, (v - .5) * sharp + .5));
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const o = i * 4, a = cut(mine[i]), b = cut(firm[i]), hill = d[o] / 255, l = .34 + hill * 1.2, dim = 20 + hill * 44;
    const inner = r < 4 && own[i] && x && y && (own[i - 1] && any[i] !== any[i - 1] || own[i - w] && any[i] !== any[i - w]) ? .7 : 1;
    const fade = Math.min(1, Math.min(x, w - x) / (w * .22)) * Math.min(1, Math.min(y, h - y) / (h * .22));     // the land around dies away
    for (let q = 0; q < 3; q++) d[o + q] = (tone[q] * l * inner) * a + (ink[q] + (dim - ink[q]) * b * fade) * (1 - a);
    d[o + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s: s * w / (cv.offsetWidth || w) };       // the middle, and map pixels to one on the screen
}
// a new picture is cut in along the logo's diagonal
function cut(what, ms = 750) {
  if (!calm.matches) what.animate([{ clipPath: 'polygon(0 0, 0 0, -40% 100%, -40% 100%)' }, { clipPath: 'polygon(0 0, 140% 0, 100% 100%, -40% 100%)' }], { duration: ms, easing: 'cubic-bezier(.7, 0, .2, 1)' });
}

/* ---------- what scrolling does ---------- */

let spot, landed = false, seen = true;
const resting = () => globe?.sleep(!seen || (pins.matches && landed));

// from the poster, down through the planet, onto the chosen country
function fall(p) {
  const on = pins.matches, k = on ? ease(part(p, .04, .66)) : 0, shape = $('#shape'), look = (e, o) => Object.assign(e.style, on ? o : Object.fromEntries(Object.keys(o).map(n => [n, ''])));
  $('#top h1').childNodes.forEach((s, i) => look(s, { transform: `translate(${(i - 2.4) * k * 55}%, ${-k * (60 + (i % 3) * 45)}%)` }));
  const out = part(p, .03, .2);
  look($('.open'), { transform: `translateX(${-ease(out) * 130}%)`, visibility: out < 1 ? 'visible' : 'hidden' });
  look($('#find'), { transform: `translateY(${ease(out) * 150}%)`, visibility: out < 1 ? 'visible' : 'hidden' });
  look($('#dusk'), { opacity: part(p, .3, .58) });
  look($('#globe'), { opacity: globe ? 1 - part(p, .66, .76) : 0, pointerEvents: p > .03 ? 'none' : '' });
  look(shape, { opacity: part(p, .62, .7) });
  const words = $('#your > div');
  [...words.children].forEach((e, i) => { const t = 1 - (1 - part(p, .7 + i * .035, .84 + i * .035)) ** 3; look(e, { opacity: t, transform: `translateX(${(1 - t) * 3.5}rem)` }); });
  look($('#your'), { visibility: p > .6 ? 'visible' : 'hidden' });
  const there = p > .8; if (there !== landed) { landed = there; } resting();
  if (globe) {
    const lat = spot && globe._latLon(spot.x, spot.y);
    globe.dive(k, spot && { x: shape.offsetLeft + shape.offsetWidth / 2, y: shape.offsetTop + shape.offsetHeight / 2, r: Math.min(16000, W / (Math.PI * 2) / (spot.s * Math.cos(lat[0]))), lon: lat[1], lat: lat[0] });
  }
}

function motion() {
  scene($('#dive'), 'pin', fall);
  // the war map opens like a shutter
  scene($('#try'), 'enter', p => { const k = 1 - ease(part(p, .15, .95)); $('#try').style.clipPath = pins.matches && k > 0 ? `polygon(${k * 26}% ${k * 16}%, ${100 - k * 8}% ${k * 4}%, ${100 - k * 26}% ${100 - k * 30}%, ${k * 8}% ${100 - k * 12}%)` : ''; });
  // the colour of the last section is wiped off the next one
  for (const s of document.querySelectorAll('[data-wipe]')) scene(s, 'enter', p => s.style.setProperty('--wipe', (1 - ease(part(p, .1, .8))) * 100 + '%'));
  // friends take their seats one by one
  $('#seats').replaceChildren(...['', 'JPN', 'DEU', 'TUR', 'IND', 'MEX', 'KOR', 'NGA', 'FRA'].map(c => el('li', {}, el('img', { src: c ? `/flags/${c}.webp` : $('#bigFlag').src, alt: '', width: 120, height: 80 }))));
  scene($('#seats'), 'enter', p => [...$('#seats').children].forEach((li, i) => li.classList.toggle('in', p > .14 + i * .035)));
  scene($('.giant'), 'rise', p => $('.giant').childNodes.forEach((s, i) => { s.style.transform = calm.matches ? '' : `translateY(${(1 - ease(part(p, .1 + i * .07, .5 + i * .07))) * 100}%)`; }));
  // messages come off the printer
  if (!calm.matches) $('#desk article').style.visibility = 'hidden';
  new IntersectionObserver(([e], o) => { if (e.isIntersecting) { o.disconnect(); print(); } }, { threshold: .4 }).observe($('#desk article'));
  year($('#year'), $('#call'));
}
const print = () => { $('#desk article').style.visibility = ''; if (!calm.matches) $('#desk article').animate([{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 1100, easing: 'steps(16)' }); };
function blur(from, w, h, r) {
  let a = from, b = new Float32Array(w * h);
  a = Float32Array.from(a);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) { let t = 0; for (let x = -r; x < w; x++) { if (x + r < w) t += a[y * w + x + r]; if (x - r - 1 >= 0) t -= a[y * w + x - r - 1]; if (x >= 0) b[y * w + x] = t / (2 * r + 1); } }
    for (let x = 0; x < w; x++) { let t = 0; for (let y = -r; y < h; y++) { if (y + r < h) t += b[(y + r) * w + x]; if (y - r - 1 >= 0) t -= b[(y - r - 1) * w + x]; if (y >= 0) a[y * w + x] = t / (2 * r + 1); } }
  }
  return a;
}

async function start() {
  const pic = picture('/img/relief.webp');
  [world, ids] = await Promise.all([json('/data/world.json'), loadIds()]);
  relief = await pic;
  for (const c of world.countries.map(c => c[1]).sort()) $('#names').append(el('option', { value: c }));
  drawUnions();
  const favourite = world.countries.findIndex(c => c[0] === localStorage.getItem('redline-home'));
  const first = favourite >= 0 ? favourite : byName('Brazil');
  try {
    globe = new Globe($('#globe'), world, ids, relief, (w, h) => (narrow.matches ? { x: w * .5, y: h * .7, r: Math.min(w * .52, h * .29) } : { x: w * .69, y: h * .72, r: Math.min(h * .55, w * .32) }));
    globe.on('pick', c => choose(c, false)).on('hover', (c, x, y) => { const t = $('#tag'); t.hidden = !(c >= 0); if (c >= 0) { t.textContent = world.countries[c][1]; t.style.translate = `${Math.min(x + 14, innerWidth - 180)}px ${y + 14}px`; } });
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; resting(); }).observe($('#dive'));
  } catch (e) { console.warn(e); $('#findNote').textContent = 'This browser can’t draw the globe, but you can still type a country.'; }
  choose(first);
  if (globe) { const g = globe.goal; if (g) { globe.lon = g[0] - .9; globe.lat = g[1]; } }
  document.body.classList.add('up');
  $('#who').onfocus = e => e.target.select();
  $('#who').oninput = e => { const c = byName(e.target.value); if (c >= 0) choose(c); };
  $('#who').onblur = e => { e.target.value = world.countries[chosen][1]; };
  $('#find').onsubmit = e => { e.preventDefault(); if (byName($('#who').value) < 0) $('#findNote').textContent = 'There’s no country by that name on the map. Try the list, or click one.'; else $('#yours').scrollIntoView(); };
  let wide = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== wide) { wide = innerWidth; spot = land($('#shape'), new Set([chosen]), { fill: '#ff4632' }); again(); } });
  dispatches();
  $('#lead').disabled = false;
  $('#lead').onclick = async () => { await mapReady; lead(shown); };
  await (mapReady = near('#try', startMap));
}
let mapReady, shown;

/* ---------- unions ---------- */

const MODS = { tax: 'tax income', factory: 'factory output', research: 'research', stability: 'stability', morale: 'morale', exports: 'export income', sea: 'naval strength', manpower: 'manpower', resources: 'raw resources', atk: 'attack', def: 'defence', air: 'air strength', speed: 'march speed', consumption: 'consumer goods use', fuel: 'fuel use', build_speed: 'construction speed', build_cost: 'construction cost', upkeep: 'army upkeep', training: 'training time', justify: 'justification time', readiness: 'readiness gain', recovery: 'recovery' };
const POINTS = new Set(['stability', 'morale']);
const modText = mods => mods.map(([fx, days]) => Object.entries(fx).map(([k, v]) => {
  const n = POINTS.has(k) ? v : Math.round(v * 100);
  return `${n > 0 ? '+' : ''}${n}${POINTS.has(k) ? '' : '%'} ${MODS[k] || k.replace(/_/g, ' ')}`;
}).join(', ') + (days ? ` for ${Math.round(days / 365)} years` : '')).join('. ');

function showUnion(f) {
  shown = f;
  land($('#unionMap'), new Set(f.members.map(code => world.countries.findIndex(c => c[0] === code))), { fill: f.color });
  cut($('#unionMap'));
  $('#lead').textContent = `Try to build ${f.name}`;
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

const CAMPS = { usa: 'American', britain: 'British', france: 'French', germany: 'German', south_europe: 'southern European', nordic: 'Nordic', russia: 'Russian', east_europe: 'eastern European', china: 'Chinese', japan: 'Japanese', korea: 'Korean', southeast_asia: 'southeast Asian', south_asia: 'south Asian', middle_east: 'Middle Eastern', israel: 'Israeli', africa: 'African', latin: 'Latin American' };
// which countries wear which, as in the game's scripts/skins.gd
const WEAR = {
  usa: 'USA PRI GUM VIR ASM MNP CAN PHL LBR',
  britain: 'GBR AUS NZL IRL IMN JEY GGY FLK CYM TCA VGB AIA SHN SGS IOT HMD FJI PNG TON',
  france: 'FRA NCL PYF WLF SPM ATF BEL LUX',
  germany: 'DEU AUT CHE LIE NLD DNK CZE ABW CUW',
  south_europe: 'ITA ESP PRT GRC CYP MLT AND ALB MKD MNE SVN HRV TUR CYN BIH KOS',
  nordic: 'SWE FIN NOR ISL ALD FRO GRL EST LVA LTU',
  russia: 'RUS BLR KAZ KGZ TJK UZB TKM ARM SRB MNG',
  east_europe: 'UKR POL SVK HUN ROU BGR MDA GEO AZE',
  china: 'CHN HKG PRK TWN',
  japan: 'JPN',
  korea: 'KOR',
  southeast_asia: 'THA VNM LAO KHM MMR MYS SGP IDN BRN TLS',
  south_asia: 'IND PAK BGD NPL LKA BTN MDV',
  middle_east: 'SAU ARE QAT KWT BHR OMN YEM IRQ IRN SYR JOR LBN PSX EGY LBY TUN DZA MAR SAH AFG SDN MRT',
  israel: 'ISR',
  africa: 'NGA GHA CIV SEN MLI BFA NER TCD CMR CAF GAB COG COD AGO ZMB ZWE MOZ MWI TZA KEN UGA RWA BDI ETH ERI DJI SOM SOL SDS NAM BWA ZAF LSO SWZ MDG GIN GNB GMB SLE TGO BEN GNQ STP CPV COM MUS SYC',
  latin: 'MEX GTM BLZ HND SLV NIC CRI PAN CUB HTI DOM JAM TTO COL VEN GUY SUR ECU PER BOL BRA PRY URY ARG CHL',
};

function arsenal() {
  let viewer, kind = 'armor', model = 'armor_latin';
  const camp = $('#camp'), note = $('#modelNote');
  camp.append(...Object.entries(CAMPS).map(([value, textContent]) => el('option', { value, textContent: textContent[0].toUpperCase() + textContent.slice(1) })));
  camp.value = 'latin';
  const load = async () => {
    for (const b of $('#kinds').children) b.ariaPressed = model === `${b.dataset.kind}_${camp.value}`;
    for (const b of $('#others').children) b.ariaPressed = model === b.dataset.model;
    if (!viewer) return;
    const want = model;
    note.textContent = 'Rolling it out…';
    try { await viewer.show(want); if (want === model) note.textContent = ''; }
    catch { note.textContent = 'That one didn’t load. Press its button to try again.'; }
  };
  for (const b of $('#kinds').children) b.onclick = () => { kind = b.dataset.kind; model = `${kind}_${camp.value}`; load(); };
  for (const b of $('#others').children) b.onclick = () => { model = b.dataset.model; load(); };
  armoury = code => {
    const set = Object.keys(WEAR).find(k => WEAR[k].split(' ').includes(code)), us = called(chosen);
    $('#kitNote').textContent = set ? `There are seventeen sets of kit in the game, and ${us} uses the ${CAMPS[set]} one. These are the actual models, so go ahead and turn them around.` : 'There are seventeen sets of kit in the game. These are the actual models, so go ahead and turn them around.';
    if (set) { camp.value = set; if (model.startsWith(kind + '_')) model = `${kind}_${set}`; load(); }
  };
  camp.onchange = () => { model = `${kind}_${camp.value}`; load(); };
  $('#model').onkeydown = e => { const by = { ArrowLeft: -.3, ArrowRight: .3 }[e.key]; if (by && viewer) { e.preventDefault(); viewer.turn(by); } };
  const near = new IntersectionObserver(async ([e]) => {
    if (!e.isIntersecting) return;
    near.disconnect();
    try { const { Viewer } = await import('./viewer.js'); viewer = new Viewer($('#model')); load(); scene($('#arsenal'), 'pass', p => viewer.pose(calm.matches ? .5 : p)); }
    catch (err) { console.warn(err); note.textContent = 'This browser can’t show 3D models.'; }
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
  catch { $('#evTitle').textContent = 'Nothing came in.'; $('#evBody').textContent = 'The messages didn’t load. Reload the page to try again.'; return; }
  let at = Math.floor(Math.random() * events.length);
  const next = () => {
    const [desk, title, body, choices] = events[at++ % events.length];
    const c = game ? game.me : chosen, seat = world.countries[c][6], big = provincesOf(world.provs.map(p => (p ? p[1] : -1)), c).filter(i => i !== seat && world.provs[i][5]).sort((a, b) => world.provs[b][4] - world.provs[a][4])[0];
    const capital = world.provs[seat]?.[5] || 'the capital', city = world.provs[big]?.[5] || capital, country = called(c);
    const fill = s => { const t = s.replace(/\{capital\}/g, capital).replace(/\{city\}/g, city).replace(/\{(country|nation|us)\}/g, country); return t[0].toUpperCase() + t.slice(1); };
    $('#evFrom').textContent = `For ${country}, from the ${desk} desk`;
    $('#evTitle').textContent = fill(title);
    $('#evBody').textContent = fill(body);
    $('#evResult').textContent = '';
    $('#evNext').hidden = true;
    $('#evChoices').replaceChildren(...choices.map(([label, fx]) => el('button', { type: 'button', textContent: fill(label), onclick: e => {
      for (const b of $('#evChoices').children) { b.disabled = true; b.ariaPressed = b === e.target; }
      $('#evResult').textContent = `What that costs or gets you: ${effects(fx)}.`;
      $('#evNext').hidden = false;
    } })));
  };
  $('#evNext').onclick = () => { next(); print(); };
  next();
}

/* ---------- screens from the game ---------- */

function folders() {
  const buttons = [...$('#verbs').children], day = $('#day'), frame = $('#viewLink'), blade = $('.blade'), LAST = buttons.length - .1; let on = 0;
  frame.append(...buttons.slice(1).map(b => el('img', { loading: 'lazy', src: `/img/game-${b.dataset.view}.webp`, width: 1600, height: 900, alt: '' })), blade);
  const sheets = [...frame.querySelectorAll('img')];
  const show = k => {
    if (k === on) return; on = k; const b = buttons[k];
    buttons.forEach((o, i) => { o.ariaPressed = i === k; });
    frame.href = sheets[k].src; $('#viewText').textContent = b.dataset.text;
    sheets.forEach((s, i) => { s.alt = i === k ? `${b.textContent}: a screen from Redline` : ''; });
  };
  // every screen is cut in over the one before, with a red blade on the edge
  const slice = at => {
    let edge = -1;
    sheets.forEach((s, i) => {
      if (!i) return; const w = clamp((at - i + .4) / .4), x = 125 - ease(w) * 125;
      s.style.clipPath = `polygon(${x}% 0, 125% 0, 100% 100%, ${x - 25}% 100%)`; s.style.visibility = w ? 'visible' : 'hidden'; if (w > 0 && w < 1) edge = x;
    });
    blade.style.clipPath = edge < 0 ? 'inset(0 0 0 100%)' : `polygon(${edge}% 0, ${edge + 1.6}% 0, ${edge - 23.4}% 100%, ${edge - 25}% 100%)`;
  };
  slice(0);
  scene(day, 'pin', p => { if (pins.matches) { slice(p * LAST); show(Math.min(buttons.length - 1, Math.floor(p * LAST + .2))); } });
  buttons.forEach((b, k) => { b.onclick = () => {
    if (pins.matches) scrollTo({ top: day.getBoundingClientRect().top + scrollY + (k + .2) / LAST * (day.offsetHeight - innerHeight) }); else { slice(k); show(k); }
  }; });
}

motion();
folders();
arsenal();
start().catch(err => {
  console.error(err);
  $('#loading').textContent = /WebGL/.test(err.message) ? 'This browser can’t draw the map (it needs WebGL 2). The rest of the page still works.' : 'The map didn’t load. Check your connection and reload the page.';
});
