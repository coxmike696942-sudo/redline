// Turns the game's own files into what the website loads. Run from the project folder: node website/tools/prep.js
const fs = require('fs'), zlib = require('zlib'), { execFileSync } = require('child_process');
const out = 'website/public/';
const world = JSON.parse(fs.readFileSync('data/world.json'));
const W = 4096, H = 2051;

// province ids at half size, taking the middle pixel; rows are stored as differences so they pack small
const big = zlib.inflateSync(fs.readFileSync('data/province_ids.bin'));
const ids = new Uint16Array(big.buffer, big.byteOffset, 8192 * 4103);
const small = new Uint16Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) small[y * W + x] = ids[(y * 2 + 1) * 8192 + x * 2 + 1];
const packed = new Uint16Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) packed[y * W + x] = small[y * W + x] - (y ? small[(y - 1) * W + x] : 0);
fs.writeFileSync(out + 'data/ids.bin', zlib.deflateRawSync(Buffer.from(packed.buffer), { level: 9 }));

// one grey picture: hills on land, depth at sea
const grey = f => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', `scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 });
const shade = grey('art/map/shade.webp'), sat = grey('art/map/terrain.webp');
const mix = Buffer.alloc(W * H);
for (let i = 0; i < mix.length; i++) mix[i] = small[i] ? Math.max(0, Math.min(255, 128 + (shade[i] - 128) * 1.6)) : 60 + sat[i] * 0.9;
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${W}x${H}`, '-i', '-', '-vf', 'scale=4096:2048', '-c:v', 'libwebp', '-quality', '58', out + 'img/relief.webp'], { input: mix });

const codes = Object.keys(world.countries).filter(c => world.provinces.some(p => p.owner === c));
const at = Object.fromEntries(codes.map((c, i) => [c, i]));
const top = Math.max(...world.provinces.map(p => p.id));
const provs = Array(top + 1).fill(0);
for (const p of world.provinces) provs[p.id] = [p.name, at[p.owner], Math.round(p.x / 2), Math.round(p.y / 2), p.pop, p.city || '', p.land, p.sea];
const countries = codes.map(c => { const n = world.countries[c]; return [c, n.name, n.pop, n.gdp, n.color, n.gov, n.capital]; });

const table = f => fs.readFileSync(f, 'utf8').replace(/Color\(([^)]*)\)/g, '[$1]');
const forms = Object.entries(JSON.parse(table('data/tables/formables.txt'))).map(([id, f]) => ({ id, name: f.name, kind: f.kind, about: f.about, mods: f.mods, members: f.members,
  color: '#' + f.color.slice(0, 3).map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('') }));
const cities = world.cities.slice(0, 900).map(c => [c[0], Math.round(c[1] / 2), Math.round(c[2] / 2), c[3], c[5]]);
fs.writeFileSync(out + 'data/world.json', JSON.stringify({ provs, countries, forms, cities }));

// events any country can get, told only with its own name, capital and cities
const events = [];
let total = 0;
for (const f of fs.readdirSync('data/events')) {
  if (f === 'news.txt') continue;
  for (const block of fs.readFileSync('data/events/' + f, 'utf8').replace(/\r/g, '').split(/\n\s*\n/)) {
    const l = block.trim().split('\n');
    if (!l[0] || !l[0].startsWith('@')) continue;
    total++;
    if (l[0].trim() !== '@any' || /\{(?!capital|city|country|nation|us\})/.test(block)) continue;
    const choices = l.slice(3).filter(x => x.startsWith('>')).map(x => x.slice(1).split('|'));
    if (choices.length < 2 || choices.some(c => /[a-z]:/.test(c[1] || ''))) continue;
    events.push([f.replace('.txt', ''), l[1], l[2], choices]);
  }
}
const step = Math.max(1, Math.floor(events.length / 180));
fs.writeFileSync(out + 'data/events.json', JSON.stringify(events.filter((_, i) => i % step === 0).slice(0, 180)));

const index = JSON.parse(fs.readFileSync('data/flags.json')), flags = fs.readFileSync('data/flags.bin');
let missing = [];
for (const c of codes) index[c] ? fs.writeFileSync(`${out}flags/${c}.webp`, flags.subarray(index[c][0], index[c][0] + index[c][1])) : missing.push(c);
const camps = ['usa', 'britain', 'france', 'germany', 'south_europe', 'nordic', 'russia', 'east_europe', 'china', 'japan', 'korea', 'southeast_asia', 'south_asia', 'middle_east', 'israel', 'africa', 'latin'];
for (const kind of ['armor', 'infantry', 'artillery', 'rocket']) for (const c of camps) fs.copyFileSync(`art/models3d/${kind}_${c}.glb`, `${out}models/${kind}_${c}.glb`);
for (const m of ['carrier', 'fighter_west', 'fighter_east', 'submarine', 'bomber_west', 'cruiser']) fs.copyFileSync(`art/models3d/${m}.glb`, `${out}models/${m}.glb`);
console.log({ nations: codes.length, provinces: world.provinces.length, cities: world.cities.length, events: total, usable: events.length, missing });
