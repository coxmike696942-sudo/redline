// Two real accounts from sign-up to deletion: setup, two-step sign-in, signing two copies of the
// game in, one joining the other. Uses the real database and leaves nothing behind.
// ENGINE=... node tools/test_live.mjs            the pages in public/ on this computer
// SITE=https://redline-strategy.pages.dev ENGINE=... node tools/test_live.mjs     the live site
import puppeteer from 'puppeteer-core';
import { existsSync, mkdtempSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from './serve.mjs';

const server = process.env.SITE ? null : await serve(0), url = process.env.SITE || `http://127.0.0.1:${server.address().port}`;
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'] });
const stamp = Date.now().toString(36), password = crypto.randomUUID(), games = [];
let failed = false;
const engine = process.env.ENGINE;      // the program that runs the game's project folder
if (!engine) { console.log('Say ENGINE=<program that runs the game>'); process.exit(1); }

// this computer's clock may be off; a phone's is not
const ahead = new Date((await fetch('https://xjqvjdcycdufwnddznmw.supabase.co/auth/v1/health')).headers.get('date')) - Date.now();
// the six digits an authenticator app would show
function totp(secret, at = Date.now()) {
  at += ahead;
  let bits = ''; for (const c of secret.replace(/=+$/, '')) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2))), count = Buffer.alloc(8); count.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = createHmac('sha1', key).update(count).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
async function person(name) {
  const page = await (await browser.createBrowserContext()).newPage(); page.setDefaultTimeout(20000); await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  page.on('pageerror', e => { console.log('page error:', e.message); failed = true; });
  return { name, page };
}
const until = (p, f, ...a) => p.page.waitForFunction(f, {}, ...a);
const press = p => p.page.evaluate(() => document.querySelector('[data-step]:not([hidden]) .btn.red:not([type=button])').click());
const stepIs = (p, n) => until(p, n => [...document.querySelectorAll('[data-step]')].findIndex(s => !s.hidden) === n, n);
const enter = async (p, fresh) => { await p.page.goto(url + '/signin' + (fresh ? '?new' : ''), { waitUntil: 'networkidle0' }); await p.page.type('#username', p.name); await p.page.type('#password', password); await p.page.click('#go'); };
const dash = p => until(p, () => document.querySelector('#dash:not([hidden])'));
async function make(p, ign, second) {
  await enter(p, true); await until(p, () => document.querySelector('#setup:not([hidden])'));
  await p.page.$eval('#ign', (e, v) => { e.value = v; }, ign); await press(p); await stepIs(p, 1);
  await (await p.page.$('#picture input[type=file]')).uploadFile('public/img/globe.webp'); await until(p, () => document.querySelector('.face').src.startsWith('data:')); await press(p); await stepIs(p, 2);
  await p.page.click('#privacy [name=public_page]'); await press(p); await stepIs(p, 3);
  if (second) {
    await p.page.evaluate(() => [...document.querySelectorAll('#twostep button')].find(b => b.textContent === 'Set it up').click());
    await p.page.waitForSelector('#newDigits'); await until(p, () => document.querySelector('.qr').naturalWidth > 0);
    p.secret = await p.page.$eval('#twostep .secret', e => e.textContent);
    await p.page.type('#newDigits', totp(p.secret)); await p.page.waitForSelector('#recovery'); p.recovery = await p.page.$eval('#recovery', e => e.textContent);
  }
  await press(p); await dash(p);
}
function game(role, folder) {
  const g = { out: '' }, run = spawn(engine, ['--headless', '--path', '..', '--script', 'res://tests/live_online.gd', '--', role, folder], { shell: process.platform === 'win32' });
  games.push(run); run.stdout.on('data', d => { g.out += d; }); run.stderr.on('data', d => { g.out += d; }); g.end = new Promise(r => run.on('close', r));
  g.says = async what => { const stop = Date.now() + 60000; while (Date.now() < stop) { const m = g.out.match(what); if (m) return m; await new Promise(r => setTimeout(r, 200)); } throw new Error(`${role} never said ${what}\n${g.out}`); };
  return g;
}
const connect = async (p, g) => {
  const [, code] = await g.says(/OPEN \S+link\?code=([A-Z0-9-]+)/);
  await p.page.goto(`${url}/link?code=${code}&with=username`); await p.page.waitForSelector('#ask:not([hidden])');
  if (await p.page.$eval('#code', e => e.textContent) !== code) throw new Error('another code on the page');
  await p.page.click('#yes'); await p.page.waitForSelector('#done:not([hidden])'); await g.says(/SIGNED IN .*/);
};
const step = async (what, f) => { if (failed) return; try { await f(); console.log('ok', what); } catch (e) { failed = true; console.log('FAILED', what, e.message); } };

const ann = await person('test_a' + stamp), bob = await person('test_b' + stamp), all = [ann, bob];
await step('two people make accounts, one with two-step sign-in', () => Promise.all([make(ann, 'Live Ann', true), make(bob, 'Live Bob', false)]));
const folder = mkdtempSync(join(tmpdir(), 'redline-live-')).replaceAll('\\', '/');
await step('their games sign in, and one joins the other', async () => {
  const host = game('host', folder), guest = game('join', folder);
  await Promise.all([connect(ann, host), connect(bob, guest)]);
  await host.says(/SIGNED IN Live Ann picture true/); await guest.says(/SIGNED IN Live Bob picture true/);
  await guest.says(/JOINED true \["Live Ann", "Live Bob"\]/); await host.says(new RegExp('LET IN ' + bob.name));
  await Promise.all([host.end, guest.end]);
  if (/SCRIPT ERROR/.test(host.out + guest.out)) throw new Error(host.out + guest.out);
});
await step('the public page', async () => { const v = await person(''); await v.page.goto(`${url}/player?name=${ann.name}`); await v.page.waitForSelector('#show:not([hidden])'); if (await v.page.$eval('#name', e => e.textContent) !== 'Live Ann') throw new Error('wrong page'); });
await step('a campaign is kept', async () => {
  await bob.page.goto(url + '/account'); await dash(bob); await bob.page.select('#home', 'CAN'); await bob.page.click('#save'); await until(bob, () => document.querySelector('#said').textContent === 'Saved.');
  await bob.page.goto(url + '/'); await bob.page.waitForSelector('body.up'); if (await bob.page.$eval('#who', e => e.value) !== 'Canada') throw new Error('home country not used');
  await bob.page.evaluate(() => document.querySelector('#try').scrollIntoView({ behavior: 'instant' })); await bob.page.waitForSelector('body.ready'); await bob.page.click('#begin');
  await bob.page.evaluate(() => { for (let i = 0; i < 40 && !document.querySelector('#act').hidden; i++) document.querySelector('#attack').click(); });
  await until(bob, () => /in your record/.test(document.querySelector('#said').textContent));
});
await step('signing in again takes the second step', async () => {
  await ann.page.goto(url + '/account'); await dash(ann); await ann.page.$eval('#signout', e => e.click()); await until(ann, () => location.pathname === '/');
  await enter(ann); await ann.page.waitForSelector('#second:not([hidden])');
  await ann.page.goto(url + '/account'); await ann.page.waitForSelector('#second:not([hidden])');
  // the code used a moment ago is not taken twice, so the next one is
  await ann.page.type('#digits', totp(ann.secret, Date.now() + 30000)); await dash(ann);
});
await step('a lost phone: the recovery code', async () => {
  await ann.page.$eval('#signout', e => e.click()); await until(ann, () => location.pathname === '/'); await enter(ann); await ann.page.waitForSelector('#second:not([hidden])');
  await ann.page.click('#lost'); await ann.page.type('#spare', ann.recovery); await ann.page.click('#second .btn'); await dash(ann);
  if (!/Set it up/.test(await ann.page.$eval('#twostep', e => e.textContent))) throw new Error('second step still on');
});
// always, also after a failure
for (const p of all) {
  try {
    await p.page.goto(url + '/account'); await dash(p); await p.page.$eval('#delete', e => e.click()); await p.page.click('dialog [value=delete]'); await until(p, () => location.pathname === '/');
    await enter(p); await until(p, () => /don’t match/.test(document.querySelector('#said').textContent)); console.log('ok deleted', p.name);
  } catch (e) { failed = true; console.log('FAILED to delete', p.name, e.message); }
}
for (const g of games) if (g.exitCode === null) g.kill();
await browser.close(); server?.close();
console.log(failed ? 'LIVE FAILED' : 'LIVE PASSED'); process.exit(failed ? 1 : 0);
