// Drives the built page in Chrome: desktop and phone, a whole campaign, the arsenal and a dispatch.
// node tools/test.mjs [folder for pictures]
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';
import { serve } from './serve.mjs';

const out = process.argv[2] || 'shots', only = process.argv[3], part = process.argv[4];       // desktop or phone, then fit (sizes and calendar) or play (the rest); all when left out
mkdirSync(out, { recursive: true });
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
const server = await serve(0), url = process.env.SITE || `http://127.0.0.1:${server.address().port}/`;
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'] });
const bad = [], check = (ok, what) => { if (!ok) bad.push(what); };
const wait = ms => new Promise(r => setTimeout(r, ms));

for (const [name, view] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  if (only && only !== name) continue;
  const page = await browser.newPage();
  page.on('console', m => m.type() === 'error' && bad.push(`${name} console: ${m.text()}`));
  page.on('pageerror', e => bad.push(`${name}: ${e.message}`));
  page.on('response', r => r.status() >= 400 && bad.push(`${name}: ${r.status()} ${r.url()}`));
  await page.setViewport(view);
  await page.goto(url, { waitUntil: 'networkidle0' });
  await page.waitForSelector('body.up', { timeout: 30000 }).catch(async () => { console.log(bad, await page.$eval('#loading', e => e.textContent)); process.exit(1); });
  await wait(1600);
  const shot = f => page.screenshot({ path: `${out}/${name}-${f}.png` });
  await shot('1-hero');
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: page scrolls sideways`);
  // the whole page follows the country
  const reads = s => page.$eval(s, e => e.textContent);
  check(/running Brazil/.test(await reads('#yourTitle')) && /Ten countries/.test(await reads('#yourBorders')), `${name}: the page does not know Brazil`);
  const spot = await page.evaluate(() => { const r = document.querySelector('#globe').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
  const [cx, cy] = name === 'phone' ? [spot[0] + spot[2] * .5, spot[1] + spot[3] * .7] : [spot[0] + spot[2] * .69, spot[1] + spot[3] * .72];
  if (name === 'desktop') {
    await page.mouse.click(cx - 130, cy + 40); await wait(300);
    check(!/running Brazil/.test(await reads('#yourTitle')), 'desktop: clicking the globe does nothing');
    const was = await page.evaluate(() => document.querySelector('#globe').toDataURL().length);
    await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx - 200, cy, { steps: 6 }); await page.mouse.up();
    check(was > 0, 'desktop: no globe');
  }
  for (const [c, words] of [['Iceland', /running Iceland/], ['Portugal', /one neighbour, Spain/], ['United Kingdom', /running the United Kingdom/], ['Fiji', /running Fiji/], ['Vatican', /running/], ['Germany', /running Germany/]]) {
    await page.$eval('#who', (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }, c);
    const seen = await reads('#yourTitle') + await reads('#yourBorders');
    check(words.test(seen) && !/undefined|NaN/.test(seen + await reads('#yourFacts')), `${name}: ${c}: ${seen}`);
  }
  if (part !== 'play') {
  // everything on a held screen fits it, in small windows and big ones, for the countries with the most to say
  const full = page.viewport();
  for (const [width, height] of name === 'phone' ? [[360, 640], [390, 844], [430, 932], [768, 1024]] : [[1366, 620], [1024, 768], [1920, 950], [2560, 1300], [3440, 1300], [1440, 900]]) {
    await page.setViewport({ ...full, width, height });
    const at = async (id, k = 0) => { await page.evaluate((id, k) => { const e = document.getElementById(id); scrollTo({ top: e.getBoundingClientRect().top + scrollY + k * (e.offsetHeight - innerHeight), behavior: 'instant' }); }, id, k); await wait(1100); };
    const box = s => page.$eval(s, e => { const b = e.getBoundingClientRect(); return { t: b.top, b: b.bottom, l: b.left, r: b.right }; }), bar = height - (await box('#year')).b + (await box('#year')).t, size = `${width}x${height}`;
    await at('dive');
    const h1 = await box('#top h1'), big = await box('.open .big'), said = await box('.open'), find = await box('#find');
    check(big.t >= h1.t + (h1.b - h1.t) * .9 && find.b < bar && (name === 'phone' || (said.b < bar && said.r < find.l)), `${size}: the poster overlaps itself ${JSON.stringify({ h1, big, said, find, bar })}`);
    for (const c of ['Russia', 'Dem. Rep. Congo', 'Bosnia and Herz.']) {
      await page.$eval('#who', (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }, c); await at('yours');
      const words = await box('#your > div'); check(words.t >= 0 && words.b <= bar && words.r <= width, `${size}: ${c} does not fit (${Math.round(words.t)} to ${Math.round(words.b)} of ${bar})`);
    }
    await at('day', .5); const head = await box('.day h2'), verbs = await box('#verbs'), words = await box('#viewText'), pic = await box('#viewLink');
    check(head.t >= 0 && verbs.b <= bar && words.b <= bar && pic.r <= width && (name === 'phone' ? true : verbs.r <= pic.l), `${size}: the game's screens do not fit ${JSON.stringify({ head, verbs, words, pic, bar })}`);
    await at('unions'); if (name === 'desktop') check((await box('#unionList')).b <= bar && (await box('#lead')).b <= bar, `${size}: the unions do not fit ${JSON.stringify([await box('#unionList'), await box('#lead'), bar])}`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${size}: page scrolls sideways`);
  }
  await page.setViewport(full); await wait(300);
  // the calendar follows the page, winds back at the end, and can be pulled
  const date = () => reads('#year b'), y0 = await page.evaluate(() => { scrollTo({ top: 0, behavior: 'instant' }); }) || (await wait(900), await date());
  await page.evaluate(() => scrollTo({ top: document.querySelector('#call').offsetTop - innerHeight, behavior: 'instant' })); await wait(900); const y1 = await date();
  await page.evaluate(() => scrollTo({ top: 1e6, behavior: 'instant' })); await wait(900); const y2 = await date();
  check(y0 === '1 January' && y1 === '31 December' && y2 === '1 January', `${name}: calendar reads ${y0}, ${y1}, ${y2}`);
  if (name === 'desktop') { const h = full.height - 12; await page.mouse.move(full.width - 60, h); await page.mouse.down(); await page.mouse.move(full.width / 2, h, { steps: 4 }); await page.mouse.up(); await wait(900); check(/June|July/.test(await date()), `the calendar cannot be pulled: ${await date()}`); }
  }
  if (part === 'fit') { await page.close(); continue; }
  await page.evaluate(() => document.querySelector('#yours').scrollIntoView({ behavior: 'instant' })); await wait(900); await shot('yours');
  await page.evaluate(() => document.querySelector('#try').scrollIntoView({ behavior: 'instant' }));
  await page.waitForSelector('body.ready', { timeout: 30000 }).catch(() => bad.push(name + ': no map'));
  await wait(1200); await shot('try');
  await page.click('#begin');
  await wait(1700);
  await shot('2-command');
  for (let i = 0; i < 40; i++) {
    const more = await page.evaluate(() => { const p = document.querySelector('#proclaim'); if (!p.hidden) p.click(); const a = document.querySelector('#act'); if (a.hidden) return false; document.querySelector('#attack').click(); return true; });
    if (!more) break;
    await wait(60);
  }
  await wait(1500);
  await shot('3-day30');
  check(await page.$eval('#said', e => /Thirty days|gone/.test(e.textContent)), `${name}: campaign did not end`);
  for (const id of ['day', 'arsenal', 'unions', 'desk', 'friends', 'credits']) {
    await page.evaluate(id => document.getElementById(id).scrollIntoView({ behavior: 'instant' }), id);
    if (id === 'day') { await page.$eval('[data-view="laws"]', b => b.click()); await wait(1500); check(await page.evaluate(() => document.querySelector('#viewLink').href.endsWith('game-laws.webp') && document.querySelector('#viewLink img[src*=laws]').naturalWidth > 0), `${name}: game screen not shown`); }
    if (id === 'arsenal') { await page.waitForNetworkIdle(); await wait(800); check(await page.$eval('#modelNote', e => !e.textContent), `${name}: model not shown`); }
    if (id === 'desk') await wait(1600);
    if (id === 'desk') await page.click('#evChoices button');
    await wait(300);
    await shot(id);
  }
  check(await page.$eval('#evResult', e => e.textContent.length > 3), `${name}: dispatch gave no result`);
  await page.evaluate(() => { [...document.querySelectorAll('#unionList button')].find(b => b.textContent === 'United Korea').click(); document.querySelector('#lead').click(); });
  await wait(1700);
  check(await page.evaluate(() => !document.querySelector('#play').hidden && /United Korea/.test(document.querySelector('#unionText').textContent)), `${name}: union not led`);
  await shot('4-lead');
  await page.close();
}
await browser.close(); server.close();
console.log(bad.length ? 'FAILED\n' + bad.join('\n') : 'SITE PASSED');
process.exit(bad.length ? 1 : 0);
