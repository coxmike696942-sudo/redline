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
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'marshal_1@redline-strategy.pages.dev', identities: [{ id: '1', identity_id: '1', user_id: '1', provider: 'email', identity_data: {} }], app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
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
      const body = r.postData() ? JSON.parse(r.postData()) : {};
      if (u.pathname === '/auth/v1/settings') return give({ external: { google: true, discord: true } });
      if (u.pathname === '/auth/v1/user') return give(user);
      if (u.pathname === '/auth/v1/signup') return body.email.startsWith('taken') ? give({ code: 'user_already_exists', error_code: 'user_already_exists', msg: 'x' }, 422) : give(session);
      if (u.pathname === '/auth/v1/token') return body.password === 'right-password' ? give(session) : give({ code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'x' }, 400);
      if (u.pathname === '/auth/v1/user/identities/authorize') return give({ url: 'https://pretend.supabase.co/auth/v1/authorize?linking=1' });
      if (r.method() === 'GET' && u.pathname === '/rest/v1/profiles') return give({ display_name: '<b>Field Marshal</b>', avatar: 'JPN', motto: 'Hold the line', colour: 'blue', pattern: 'rays', home_country: 'BRA', created_at: '2026-12-31T12:00:00Z' });
      if (r.method() === 'GET' && u.pathname === '/rest/v1/campaigns') return give([{ country: 'DEU', union_name: null, gained: 31, held: 43, fought_at: '2026-12-31T12:00:00Z' }, { country: 'FRA', union_name: 'European Federation', gained: -2, held: 11, fought_at: '2026-12-30T12:00:00Z' }]);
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

  // username and password
  const enter = async (n, p) => { await page.$eval('#username', (e, v) => { e.value = v; }, n); await page.$eval('#password', (e, v) => { e.value = v; }, p); await page.click('#go'); };
  const hears = (words, what) => until(page, w => document.querySelector('#said').textContent.includes(w), say(what), words);
  await page.goto(url + '/signin'); await page.waitForSelector('[data-provider=google]:not(:disabled)'); await page.click('#modeNew');
  await look('signup');
  await enter('no spaces!', 'right-password'); await hears('3 to 20', 'odd username let through');
  await enter('Marshal_1', 'short'); await hears('at least 8', 'short password let through');
  check(!sent.some(x => x[1].includes('/signup')), say('a bad form was sent'));
  await enter('taken_name', 'right-password'); await hears('taken', 'taken username not explained');
  await page.click('#modeIn'); await enter('Marshal_1', 'wrong-password'); await hears('do not match', 'wrong password not explained');
  await page.click('#modeNew'); await enter('Marshal_1', 'right-password');
  await until(page, () => location.pathname === '/account' && document.querySelector('#dash:not([hidden])'), say('account does not open after signing up'));
  const up = JSON.parse(sent.findLast(x => x[1].includes('/signup'))[2]);
  check(up.email === 'marshal_1@redline-strategy.pages.dev' && up.data.full_name === 'Marshal_1', say('wrong sign-up sent'));

  // the dashboard
  const label = () => page.$eval('#card', e => e.getAttribute('aria-label'));
  check(await label() === 'Your card: <b>Field Marshal</b>, Lieutenant, Brazil. Hold the line', say('card is wrong: ' + await label()));
  check(/9 more provinces to Captain/.test(await text(page, '#rank')) && (await page.$$('#rows tr')).length === 2, say('record is wrong'));
  check(await text(page, '#door') === 'Account' && /username is marshal_1/.test(await text(page, '#since')), say('account details are wrong'));
  await look('account');
  const before = await page.$eval('#card', e => e.toDataURL());
  await page.$eval('#name', e => { e.value = '  New Name '; }); await page.select('#avatar', 'BRA'); await page.select('#home', 'JPN');
  await page.click('#colours [title=Forest]'); await page.click('#patterns [title=Stripes]');
  await until(page, was => document.querySelector('#card').toDataURL() !== was && /New Name/.test(document.querySelector('#card').getAttribute('aria-label')), say('card does not follow the form'), before);
  await page.click('#save'); await hears('Saved.', 'not saved');
  const patch = sent.find(x => x[0] === 'PATCH');
  check(patch && patch[1].includes('id=eq.' + user.id) && patch[2] === '{"display_name":"New Name","motto":"Hold the line","avatar":"BRA","colour":"forest","pattern":"stripes","home_country":"JPN"}', say('wrong change sent'));
  await page.type('#old', 'wrong-password'); await page.type('#new', 'another-password'); await page.click('#change button');
  await until(page, () => /present password is not right/.test(document.querySelector('#saidWays').textContent), say('password changed without the old one'));
  await page.$eval('#delete', e => e.click()); await page.waitForSelector('dialog[open]'); await page.screenshot({ path: `${out}/${name}-delete.png` }); await page.click('dialog [value=keep]');
  check(!sent.some(x => x[1].includes('delete_my_account')), say('keeping the account deleted it'));
  await Promise.all([page.waitForNavigation(), page.$eval('#ways button', e => e.click())]);
  check(page.url().includes('linking=1'), say('connecting an account goes wrong'));

  // a finished campaign is kept, and starts with the home country
  if (name === 'desktop') {
    await page.goto(url + '/'); await page.waitForSelector('body.ready', { timeout: 20000 });
    check(await page.$eval('#who', e => e.value) === 'Japan', say('home country is not offered'));
    await page.click('#pick button');
    for (let i = 0; i < 40; i++) if (!await page.evaluate(() => { if (document.querySelector('#act').hidden) return false; document.querySelector('#attack').click(); return true; })) break;
    await hears('in your service record', 'campaign not kept');
    const kept = sent.filter(x => x[0] === 'POST' && x[1].startsWith('/rest/v1/campaigns'));
    check(kept.length === 1 && JSON.parse(kept[0][2]).country === 'JPN', say('wrong campaign sent'));
  }
  await page.goto(url + '/account'); await page.waitForSelector('#dash:not([hidden])');
  await page.$eval('#signout', e => e.click()); await until(page, () => location.pathname === '/', say('sign out does not go home'));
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
