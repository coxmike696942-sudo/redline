// Sign-in, account, download, privacy and 404 pages, with Supabase and GitHub played by this script.
// node tools/test_pages.mjs [folder for pictures]
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';
import { serve } from './serve.mjs';

const out = process.argv[2] || 'shots';
mkdirSync(out, { recursive: true });
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
const server = await serve(0), url = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'] });
const bad = [], check = (ok, what) => { if (!ok) bad.push(what); };

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), only = process.argv[3];      // desktop or phone; both when left out
const OWN = '@redline-strategy.pages.dev', exp = Math.floor(Date.now() / 1000) + 3600;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

// one pretend player and what the service knows about them
function player({ done = true, factor = false } = {}) {
  const me = {
    factors: factor ? [{ id: 'f1', factor_type: 'totp', status: 'verified', friendly_name: 'x' }] : [], aal: 'aal1', recovery: 'AAAAA-BBBBB-CCCCC-DDDDD',
    profile: { id: '00000000-0000-4000-8000-000000000001', username: 'marshal_1', display_name: done ? '<b>Field Marshal</b>' : 'Marshal_1', avatar: done ? 'JPN' : null, picture: null, motto: 'Hold the line', colour: 'blue', pattern: 'rays', home_country: done ? 'BRA' : null, created_at: '2026-12-31T12:00:00Z', onboarded_at: done ? '2026-12-31T12:00:00Z' : null, public_page: false, show_picture: true, show_country: true, keep_record: true, blocked: [] },
    devices: [{ id: 'd1', created_at: '2026-12-31T12:00:00Z', seen_at: new Date().toISOString() }],
  };
  me.user = () => ({ id: me.profile.id, aud: 'authenticated', role: 'authenticated', email: 'marshal_1' + OWN, factors: me.factors, identities: [{ id: '1', identity_id: '1', user_id: '1', provider: 'email', identity_data: {} }], app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' });
  me.session = () => ({ access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: me.profile.id, exp, role: 'authenticated', aal: me.aal, amr: [] })}.${b64('x')}`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: me.user() });
  return me;
}

async function open(view, me = player(), { released = true } = {}) {
  const context = await browser.createBrowserContext(), page = await context.newPage(), sent = [];
  await page.setViewport(view);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);       // no page-change animation in the way of a click
  page.on('pageerror', e => bad.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', r => {
    const u = new URL(r.url()), give = (body, status = 200) => r.respond({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
    if (u.pathname === '/js/config.js') return r.respond({ contentType: 'text/javascript', body: "export const SUPABASE_URL='https://pretend.supabase.co',SUPABASE_KEY='sb_publishable_pretend',REPO='some/repo';" });
    if (u.host === 'pretend.supabase.co') {
      if (r.method() === 'OPTIONS') return r.respond({ status: 204, headers: cors });
      sent.push([r.method(), u.pathname + u.search, r.postData()]);
      const body = r.postData() ? JSON.parse(r.postData()) : {}, no = (code, status = 422) => give({ code, error_code: code, msg: 'x' }, status), p = u.pathname, open = me.aal === 'aal2' || !me.factors.some(f => f.status === 'verified');
      if (p === '/auth/v1/authorize') return r.respond({ contentType: 'text/html', body: 'provider' });
      if (p === '/auth/v1/settings') return give({ external: { google: true, discord: true } });
      if (p === '/auth/v1/user') return give(me.user());
      if (p === '/auth/v1/signup') { me.aal = 'aal1'; return give(me.session()); }
      if (p === '/auth/v1/token') { if (u.search.includes('refresh')) return give(me.session()); if (body.password !== 'right-password') return no('invalid_credentials', 400); me.aal = 'aal1'; return give(me.session()); }
      if (p === '/auth/v1/user/identities/authorize') return give({ url: 'https://pretend.supabase.co/auth/v1/authorize?linking=1' });
      if (p === '/auth/v1/factors') { me.factors = [{ id: 'f1', factor_type: 'totp', status: 'unverified', friendly_name: body.friendly_name }]; return give({ id: 'f1', type: 'totp', totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9" fill="#000"/></svg>', secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://x' } }); }
      if (p.endsWith('/challenge')) return give({ id: 'c1', expires_at: exp });
      if (p.endsWith('/verify')) { if (body.code !== '123456') return no('mfa_verification_failed'); me.factors[0].status = 'verified'; me.aal = 'aal2'; return give(me.session()); }
      if (r.method() === 'DELETE' && p.startsWith('/auth/v1/factors/')) { me.factors = []; me.aal = 'aal1'; return give({ id: 'f1' }); }
      if (p === '/rest/v1/rpc/username_free') return give(!body.wanted.startsWith('taken'));
      if (p === '/rest/v1/rpc/link_approve') return give(body.code === 'ABCD2345');
      if (p === '/rest/v1/rpc/new_recovery_code') return give(me.recovery);
      if (p === '/rest/v1/rpc/use_recovery_code') { const ok = body.code === me.recovery; if (ok) me.factors = []; return give(ok); }
      if (p === '/rest/v1/rpc/player_page') return give(body.wanted === 'bob' ? { username: 'bob', name: 'Bob <i>', colour: 'teal', picture: null, flag: 'FRA', country: null, motto: 'Hi', pattern: 'grid', joined: '2026-12-31T12:00:00Z', campaigns: 3, gained: 45 } : null);
      if (p === '/rest/v1/profiles') {
        if (r.method() === 'GET') return give(open ? [me.profile] : []);
        if (body.username?.startsWith('taken')) return give({ code: '23505', message: 'duplicate' }, 409);
        Object.assign(me.profile, body);
      }
      if (r.method() === 'GET' && p === '/rest/v1/game_devices') return give(me.devices);
      if (r.method() === 'GET' && p === '/rest/v1/campaigns') return give([{ country: 'DEU', union_name: null, gained: 31, held: 43, fought_at: '2026-12-31T12:00:00Z' }, { country: 'FRA', union_name: 'European Federation', gained: -2, held: 11, fought_at: '2026-12-30T12:00:00Z' }]);
      return r.respond({ status: 204, headers: cors });
    }
    if (u.host === 'api.github.com') return released ? give({ tag_name: 'v1.0', published_at: '2026-12-31T12:00:00Z', assets: [{ name: 'Redline-Setup.exe', size: 283064969, browser_download_url: 'https://github.com/some/repo/releases/download/v1.0/Redline-Setup.exe', digest: 'sha256:' + 'ab'.repeat(32) }] }) : give({}, 404);
    r.continue();
  });
  return { page, context, sent, me };
}
const text = (page, s) => page.$eval(s, e => e.textContent);
const until = (page, f, what, ...a) => page.waitForFunction(f, { timeout: 8000 }, ...a).catch(() => bad.push(what));

async function run(name, view) {
  const { page, context, sent, me } = await open(view, player({ done: false })), say = w => `${name}: ${w}`;
  const look = async (f, p = page) => { await p.evaluate(() => document.fonts.ready); check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), say(f + ' scrolls sideways')); await p.screenshot({ path: `${out}/${name}-${f}.png`, fullPage: true }); };
  const at = (path, what, p = page) => until(p, x => location.pathname === x, say(what), path);
  const hears = (words, what, where = '#said', p = page) => until(p, (w, s) => document.querySelector(s)?.textContent.includes(w), say(what), words, where);

  await page.goto(url + '/account'); await at('/signin', 'account opens without signing in');
  await until(page, () => !document.querySelector('[data-provider]').disabled, say('sign-in buttons stay off'));
  await look('signin');
  for (const p of ['google', 'discord']) {
    await page.goto(url + '/signin'); await page.waitForSelector(`[data-provider=${p}]:not(:disabled)`);
    await Promise.all([page.waitForNavigation(), page.click(`[data-provider=${p}]`)]);
    const go = new URL(page.url()).searchParams;
    check(go.get('provider') === p && go.get('redirect_to') === url + '/account' && go.get('code_challenge'), say(p + ' sign-in goes wrong'));
  }
  await page.goto(url + '/account?error=access_denied'); await hears('didn’t go through', 'a refused sign-in is not explained');

  // the game sends somebody here who has never been before
  await page.goto(url + '/link?code=ABCD-2345&with=discord'); await until(page, () => location.host === 'pretend.supabase.co', say('the game cannot open Discord'));
  check(new URL(page.url()).searchParams.get('provider') === 'discord', say('the game opens the wrong way in'));
  await page.goto(url + '/link?code=ABCD-2345&with=username'); await at('/signin', 'connecting the game does not ask to sign in');
  const enter = async (n, p) => { await page.$eval('#username', (e, v) => { e.value = v; }, n); await page.$eval('#password', (e, v) => { e.value = v; }, p); await page.click('#go'); };
  await page.waitForSelector('[data-provider=google]:not(:disabled)'); await page.click('#modeNew'); await look('signup');
  await enter('no spaces!', 'right-password'); await hears('3 to 20', 'odd username let through');
  await enter('Marshal_1', 'short'); await hears('at least 8', 'short password let through');
  await enter('taken_name', 'right-password'); await hears('already has', 'taken username not explained');
  check(!sent.some(x => x[1].includes('/signup')), say('a bad form was sent'));
  await page.click('#modeIn'); await enter('Marshal_1', 'wrong-password'); await hears('don’t match', 'wrong password not explained');
  await page.click('#modeNew'); await enter('Marshal_1', 'right-password');
  const up = await page.waitForFunction(() => location.pathname === '/welcome' && !document.querySelector('#setup').hidden, { timeout: 8000 }).then(() => true, () => false);
  check(up, say('a new player is not asked to set up'));
  check(JSON.parse(sent.findLast(x => x[1].includes('/signup'))[2]).email === 'marshal_1' + OWN, say('wrong sign-up sent'));

  // setting up
  const step = n => until(page, n => [...document.querySelectorAll('[data-step]')].findIndex(s => !s.hidden) === n, say('setup stops before step ' + n), n);
  const press = () => page.evaluate(() => document.querySelector('[data-step]:not([hidden]) .btn.red:not([type=button])').click());
  await look('welcome-1');
  check(await page.$eval('#handle', e => e.disabled && e.value === 'marshal_1') && /signed in as marshal_1/.test(await text(page, '#as')), say('setup does not know who this is'));
  await page.$eval('#ign', e => { e.value = 'x'; }); await press(); await hears('at least 2', 'a short name passes');
  await page.$eval('#ign', e => { e.value = ' Iron Bob '; }); await press(); await step(1);
  check(me.profile.display_name === 'Iron Bob', say('name not saved'));
  await (await page.$('#picture input[type=file]')).uploadFile('public/img/globe.webp');
  await until(page, () => document.querySelector('.face').src.startsWith('data:image/jpeg'), say('picture not taken')); await look('welcome-2'); await press(); await step(2);
  check(me.profile.picture?.startsWith('data:image/jpeg;base64,') && me.profile.picture.length <= 40000, say('picture not saved'));
  await page.click('#privacy [name=public_page]'); await look('welcome-3'); await press(); await step(3);
  check(me.profile.public_page === true && me.profile.show_picture === true, say('privacy not saved'));
  await page.evaluate(() => [...document.querySelectorAll('#twostep button')].find(b => b.textContent === 'Set it up').click());
  await page.waitForSelector('#newDigits'); await until(page, () => document.querySelector('.qr').naturalWidth > 0, say('no QR code')); await look('welcome-4');
  await page.type('#newDigits', '111111'); await until(page, () => /isn’t right/.test(document.querySelector('#twostep').textContent), say('a wrong code passes'));
  await page.click('#newDigits', { count: 3 }); await page.type('#newDigits', '123456');
  await until(page, w => document.querySelector('#recovery')?.textContent === w, say('no recovery code'), me.recovery); await look('welcome-5');
  await press();

  // and on to connecting the game, which was the point
  await until(page, () => location.pathname === '/link' && !document.querySelector('#ask').hidden, say('setup does not return to the game'));
  check(await text(page, '#code') === 'ABCD-2345' && /Iron Bob \(@marshal_1\)/.test(await text(page, '#as')), say('the wrong game or player is shown')); await look('link');
  check(!sent.some(x => x[1].includes('link_approve')), say('the game was approved without asking'));
  await page.click('#yes'); await hears('You’re in', 'the game is not connected', '#doneTitle'); await look('link-done');
  await page.goto(url + '/link?code=ZZZZ-9999'); await page.waitForSelector('#ask:not([hidden])'); await page.click('#yes'); await hears('run out', 'an old code is not explained', '#doneTitle');

  // the second step at the next sign-in, and a lost phone
  me.aal = 'aal1'; await page.evaluate(() => localStorage.clear());
  await page.goto(url + '/signin'); await page.waitForSelector('[data-provider=google]:not(:disabled)'); await enter('Marshal_1', 'right-password');
  await until(page, () => !document.querySelector('#second').hidden, say('no second step')); await look('second');
  await page.goto(url + '/account'); await at('/signin', 'the account opens without the second step'); await page.waitForSelector('#second:not([hidden])');
  await page.type('#digits', '000000'); await hears('isn’t right', 'a wrong second code passes');
  await page.click('#lost'); await page.type('#spare', 'WRONG'); await page.click('#second .btn'); await hears('not the right recovery', 'a wrong recovery code passes');
  await page.$eval('#spare', (e, v) => { e.value = v; }, me.recovery); await page.click('#second .btn');
  await until(page, () => location.pathname === '/account' && document.querySelector('#dash:not([hidden])'), say('the recovery code does not let me in'));
  check(!me.factors.length && /Set it up/.test(await text(page, '#twostep')), say('the second step stays on after recovery'));

  // the account page
  Object.assign(me.profile, player().profile); await page.goto(url + '/account'); await page.waitForSelector('#dash:not([hidden])');
  const label = () => page.$eval('#card', e => e.getAttribute('aria-label'));
  check(await label() === 'Your card: <b>Field Marshal</b>, Lieutenant, Brazil. Hold the line', say('card is wrong: ' + await label()));
  check(/9 more provinces to make Captain/.test(await text(page, '#rank')) && (await page.$$('#rows tr')).length === 2, say('record is wrong'));
  check(await text(page, '#door') === 'Account' && /sign in as marshal_1/.test(await text(page, '#since')), say('account details are wrong'));
  await look('account');
  const before = await page.$eval('#card', e => e.toDataURL());
  await page.$eval('#name', e => { e.value = '  New Name '; }); await page.select('#picture select', 'BRA'); await page.select('#home', 'JPN');
  await page.click('#colours [title=Forest]'); await page.click('#patterns [title=Stripes]');
  await until(page, was => document.querySelector('#card').toDataURL() !== was && /New Name/.test(document.querySelector('#card').getAttribute('aria-label')), say('card does not follow the form'), before);
  await page.click('#save'); await hears('Saved.', 'not saved');
  const patch = sent.findLast(x => x[0] === 'PATCH');
  check(patch[1].includes('id=eq.' + me.profile.id) && patch[2] === '{"display_name":"New Name","motto":"Hold the line","picture":null,"avatar":"BRA","colour":"forest","pattern":"stripes","home_country":"JPN"}', say('wrong change sent: ' + patch[2]));
  await page.click('#switches [name=show_country]'); await hears('Saved.', 'privacy not saved', '#saidPrivacy'); check(me.profile.show_country === false, say('privacy switch does nothing'));
  await page.type('#blockName', '@Rude_Guy'); await page.click('#block .btn'); await hears('@rude_guy', 'nobody was blocked', '#blocked'); check(me.profile.blocked.join() === 'rude_guy', say('block not sent'));
  await page.click('#blocked button'); await until(page, () => !document.querySelector('#blocked li'), say('unblocking does nothing'));
  await page.evaluate(() => document.querySelector('#devices button').click()); await hears('None yet', 'the game stays signed in', '#devices');
  await page.type('#old', 'wrong-password'); await page.type('#new', 'another-password'); await page.click('#change .btn');
  await hears('not the password', 'password changed without the old one', '#saidWays');
  await page.$eval('#delete', e => e.click()); await page.waitForSelector('dialog[open]'); await page.screenshot({ path: `${out}/${name}-delete.png` }); await page.click('dialog [value=keep]');
  check(!sent.some(x => x[1].includes('delete_my_account')), say('keeping the account deleted it'));
  await Promise.all([page.waitForNavigation(), page.$eval('#ways button', e => e.click())]);
  check(page.url().includes('linking=1'), say('connecting an account goes wrong'));

  // a finished campaign is kept, and the front page starts with the home country
  if (name === 'desktop') {
    await page.goto(url + '/'); await page.waitForSelector('body.up', { timeout: 20000 });
    check(await page.$eval('#who', e => e.value) === 'Japan', say('home country is not offered'));
    await page.evaluate(() => document.querySelector('#try').scrollIntoView({ behavior: 'instant' })); await page.waitForSelector('body.ready', { timeout: 20000 });
    await page.click('#begin');
    for (let i = 0; i < 40; i++) if (!await page.evaluate(() => { if (document.querySelector('#act').hidden) return false; document.querySelector('#attack').click(); return true; })) break;
    await hears('in your record', 'campaign not kept');
    const kept = sent.filter(x => x[0] === 'POST' && x[1].startsWith('/rest/v1/campaigns'));
    check(kept.length === 1 && JSON.parse(kept[0][2]).country === 'JPN', say('wrong campaign sent'));
  }
  await page.goto(url + '/account'); await page.waitForSelector('#dash:not([hidden])');
  await page.$eval('#signout', e => e.click()); await at('/', 'sign out does not go home');
  check(await page.evaluate(() => !localStorage.getItem('sb-pretend-auth-token')), say('still signed in after signing out'));

  await page.goto(url + '/player?name=bob'); await page.waitForSelector('#show:not([hidden])', { timeout: 8000 }).catch(() => bad.push(say('no player page')));
  check(await text(page, '#name') === 'Bob <i>' && /Captain/.test(await text(page, '#facts')), say('player page is wrong')); await look('player');
  await page.goto(url + '/player?name=hidden'); await hears('no public page', 'a private page is not explained', '#loading');
  await page.goto(url + '/download'); await page.waitForSelector('#get:not([hidden])', { timeout: 8000 }).catch(() => bad.push(say('no download button')));
  check(/^Version 1.0, 283 MB/.test(await text(page, '#state')) && (await page.$eval('#get', e => e.href)).endsWith('Redline-Setup.exe'), say('download is wrong'));
  await look('download');
  await page.goto(url + '/privacy'); await look('privacy');
  await page.goto(url + '/404'); await look('404');
  await context.close();
}
await Promise.all([['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]].filter(([n]) => !only || n === only).map(([n, v]) => run(n, v).catch(e => bad.push(n + ' stopped: ' + e.stack.split('\n').slice(0, 6).join(' ')))));
if (!only || only === 'desktop') {
  const { page, context } = await open({ width: 1440, height: 900 }, player(), { released: false });
  await page.goto(url + '/download'); await until(page, () => /isn’t out yet/.test(document.querySelector('#state').textContent) && document.querySelector('#get').hidden, 'missing release not explained');
  await context.close();
}
await browser.close(); server.close();
console.log(bad.length ? 'FAILED\n' + bad.join('\n') : 'PAGES PASSED');
process.exit(bad.length ? 1 : 0);
