// Somebody's public page: /player?name=their_username
import { db, el } from './session.js';
import { draw, rank } from './card.js';

const $ = s => document.querySelector(s), name = new URLSearchParams(location.search).get('name') || '';
try {
  const [{ data: p, error }, countries] = await Promise.all([db.rpc('player_page', { wanted: name }), fetch('/data/countries.json').then(r => r.json())]);
  if (error) throw error;
  if (!p) $('#loading').textContent = 'There’s no public page by that name. They may have it switched off.';
  else {
    const src = p.picture || (p.flag && `/flags/${p.flag}.webp`), country = Object.fromEntries(countries)[p.country], grade = rank(p.gained);
    const picture = src && await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
    document.title = `${p.name}, Redline`;
    $('#name').textContent = p.name; $('#handle').textContent = '@' + p.username;
    $('#facts').append(...[['Rank', grade.name], ['Campaigns', p.campaigns], ['Provinces gained', p.gained], ['Playing since', new Date(p.joined).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })]].map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
    await draw($('#card'), { name: p.name, motto: p.motto, colour: p.colour, pattern: p.pattern, country, rankName: grade.name, picture, isFlag: !p.picture });
    $('#loading').hidden = true; $('#show').hidden = false;
  }
} catch (e) { console.error(e); $('#loading').textContent = 'That didn’t load. Check your connection and reload the page.'; }
