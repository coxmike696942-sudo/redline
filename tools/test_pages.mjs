// Sign-in, account, download, privacy and 404 pages, with Supabase and GitHub played by this script.
// node tools/test_pages.mjs [folder for pictures]
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';
import { serve } from './serve.mjs';

const out = process.argv[2] || 'shots';
mkdirSync(out, { recursive: true });
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
const server = await serve(0), url = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
const bad = [], check = (ok, what) => { if (!ok) bad.push(what); };

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'commander@example.com', app_metadata: { provider: 'discord' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const exp = Math.floor(Date.now() / 1000) + 3600;
const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp, role: 'authenticated' })}.${b64('x')}`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

async function open(view, { released = true } = {}) {
  const context = await browser.createBrowserContext(), page = await context.newPage(), sent = [];
  await page.setViewport(view);
  page.on('pageerror', e => bad.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', r => {
    const u = new URL(r.url()), give = (body, status = 200) => r.respond({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
    if (u.pathname === '/js/config.js') return r.respond({ contentType: 'text/javascript', body: "export const SUPABASE_URL='https://pretend.supabase.co',SUPABASE_KEY='sb_publishable_pretend',REPO='some/repo';" });
    if (u.host === 'pretend.supabase.co') {
      if (r.method() === 'OPTIONS') return r.respond({ status: 204, headers: cors });
      sent.push([r.method(), u.pathname + u.search, r.postData()]);
      if (u.pathname === '/auth/v1/authorize') return r.respond({ contentType: 'text/html', body: 'provider' });
      if (r.method() === 'GET' && u.pathname === '/rest/v1/profiles') return give({ display_name: '<b>Field Marshal</b>', avatar: 'JPN', created_at: '2026-12-31T12:00:00Z' });
      return r.respond({ status: 204, headers: cors });
    }
    if (u.host === 'api.github.com') return released ? give({ tag_name: 'v1.0', published_at: '2026-12-31T12:00:00Z', assets: [{ name: 'Redline-Setup.exe', size: 283064969, browser_download_url: 'https://github.com/some/repo/releases/download/v1.0/Redline-Setup.exe', digest: 'sha256:' + 'ab'.repeat(32) }] }) : give({}, 404);
    r.continue();
  });
  return { page, context, sent };
}
const text = (page, s) => page.$eval(s, e => e.textContent);
const until = (page, f, what, ...a) => page.waitForFunction(f, { timeout: 8000 }, ...a).catch(() => bad.push(what));

for (const [name, view] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const { page, context, sent } = await open(view), say = w => `${name}: ${w}`;
  const look = async f => { await page.evaluate(() => document.fonts.ready); check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), say(f + ' scrolls sideways')); await page.screenshot({ path: `${out}/${name}-${f}.png`, fullPage: true }); };

  await page.goto(url + '/account');
  await until(page, () => location.pathname === '/signin', say('account open without signing in'));
  await until(page, () => !document.querySelector('[data-provider]').disabled, say('sign-in buttons stay off'));
  await look('signin');
  for (const p of ['google', 'discord']) {
    await page.goto(url + '/signin'); await page.waitForSelector(`[data-provider=${p}]:not(:disabled)`);
    await Promise.all([page.waitForNavigation(), page.click(`[data-provider=${p}]`)]);
    const go = new URL(page.url()).searchParams;
    check(go.get('provider') === p && go.get('redirect_to') === url + '/account' && go.get('code_challenge'), say(p + ' sign-in goes wrong'));
  }
  await page.goto(url + '/account?error=access_denied');
  await until(page, () => /not finished/.test(document.querySelector('#said')?.textContent), say('a refused sign-in is not explained'));

  await page.evaluate(s => localStorage.setItem('sb-pretend-auth-token', s), JSON.stringify(session));
  await page.goto(url + '/account'); await page.waitForSelector('#pass:not([hidden])', { timeout: 8000 }).catch(() => bad.push(say('account does not open')));
  check(await text(page, '#title') === '<b>Field Marshal</b>', say('name is not shown as plain text'));
  check(await text(page, '#door') === 'Account', say('header still says Sign in'));
  await until(page, () => document.querySelector('#picture').naturalWidth > 0, say('flag not shown'));
  await look('account');
  await page.$eval('#name', e => { e.value = '  New Name '; }); await page.select('#avatar', 'BRA'); await page.click('#save');
  await until(page, () => document.querySelector('#said').textContent === 'Saved.', say('not saved'));
  const patch = sent.find(s => s[0] === 'PATCH');
  check(patch && patch[1].includes('id=eq.' + user.id) && patch[2] === '{"display_name":"New Name","avatar":"BRA"}', say('wrong change sent'));
  await page.click('#delete'); await page.waitForSelector('dialog[open]'); await look('delete'); await page.click('dialog [value=keep]');
  check(!sent.some(s => s[1].includes('delete_my_account')), say('keeping the account deleted it'));
  await page.click('#signout'); await until(page, () => location.pathname === '/', say('sign out does not go home'));
  check(await page.evaluate(() => !localStorage.getItem('sb-pretend-auth-token')), say('still signed in after signing out'));

  await page.goto(url + '/download'); await page.waitForSelector('#get:not([hidden])', { timeout: 8000 }).catch(() => bad.push(say('no download button')));
  check(/^Version 1.0, 283 MB/.test(await text(page, '#state')) && (await page.$eval('#get', e => e.href)).endsWith('Redline-Setup.exe'), say('download is wrong'));
  await look('download');
  await page.goto(url + '/privacy'); await look('privacy');
  await page.goto(url + '/404'); await look('404');
  await context.close();
}
const { page, context } = await open({ width: 1440, height: 900 }, { released: false });
await page.goto(url + '/download'); await until(page, () => /not out yet/.test(document.querySelector('#state').textContent) && document.querySelector('#get').hidden, 'missing release not explained');
await context.close(); await browser.close(); server.close();
console.log(bad.length ? 'FAILED\n' + bad.join('\n') : 'PAGES PASSED');
process.exit(bad.length ? 1 : 0);
