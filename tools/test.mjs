// Drives the built page in Chrome: desktop and phone, a whole campaign, the arsenal and a dispatch.
// node tools/test.mjs [folder for pictures]
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';
import { serve } from './serve.mjs';

const out = process.argv[2] || 'shots', only = process.argv[3];       // desktop or phone; both when left out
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
  await page.waitForSelector('body.ready', { timeout: 30000 }).catch(async () => { console.log(bad, await page.$eval('#loading', e => e.textContent)); process.exit(1); });
  await wait(1600);
  const shot = f => page.screenshot({ path: `${out}/${name}-${f}.png` });
  await shot('1-hero');
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: page scrolls sideways`);
  await page.click('#pick button');
  await wait(1700);
  await shot('2-command');
  for (let i = 0; i < 40; i++) {
    const more = await page.evaluate(() => { const p = document.querySelector('#proclaim'); if (!p.hidden) p.click(); const a = document.querySelector('#act'); if (a.hidden) return false; document.querySelector('#attack').click(); return true; });
    if (!more) break;
    await wait(60);
  }
  await wait(1500);
  await shot('3-day30');
  check(await page.$eval('#said', e => /Thirty days|fallen/.test(e.textContent)), `${name}: campaign did not end`);
  for (const id of ['game', 'unions', 'arsenal', 'dispatches']) {
    await page.evaluate(id => document.getElementById(id).scrollIntoView({ behavior: 'instant' }), id);
    if (id === 'game') { await page.click('[data-view="laws"]'); await page.waitForNetworkIdle(); check(await page.$eval('#view', e => e.src.endsWith('game-laws.webp') && e.naturalWidth > 0), `${name}: game screen not shown`); }
    if (id === 'arsenal') { await page.waitForNetworkIdle(); await wait(800); check(await page.$eval('#modelNote', e => !e.textContent), `${name}: model not shown`); }
    if (id === 'dispatches') await page.click('#evChoices button');
    await wait(300);
    await shot(id);
  }
  check(await page.$eval('#evResult', e => e.textContent.length > 3), `${name}: dispatch gave no result`);
  await page.evaluate(() => document.querySelector('#lead').click());
  await wait(1700);
  check(await page.evaluate(() => !document.querySelector('#play').hidden && /United Korea/.test(document.querySelector('#unionText').textContent)), `${name}: union not led`);
  await shot('4-lead');
  await page.close();
}
await browser.close(); server.close();
console.log(bad.length ? 'FAILED\n' + bad.join('\n') : 'SITE PASSED');
process.exit(bad.length ? 1 : 0);
