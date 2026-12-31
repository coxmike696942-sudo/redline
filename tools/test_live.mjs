// The whole life of a real account on the live site: sign up, change the card, fight, sign out,
// sign in, delete. Uses the real database and leaves nothing behind. node tools/test_live.mjs
import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
const url = process.env.SITE || 'https://redline-strategy.pages.dev', name = 'test_' + Date.now().toString(36), password = crypto.randomUUID();
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage(); page.setDefaultTimeout(20000);
page.on('pageerror', e => { console.log('page error:', e.message); process.exitCode = 1; });
const step = async (what, f) => { try { await f(); console.log('ok', what); } catch (e) { console.log('FAILED', what, e.message, await page.$eval('#said', x => x.textContent).catch(() => '')); await browser.close(); process.exit(1); } };
const open = () => page.waitForFunction(() => document.querySelector('#dash:not([hidden])'));
const enter = async fresh => { await page.goto(url + '/signin', { waitUntil: 'networkidle0' }); if (fresh) await page.click('#modeNew'); await page.type('#username', name); await page.type('#password', password); await page.click('#go'); await open(); };
await step('sign up', () => enter(true));
await step('change the card', async () => { await page.type('#motto', 'Test only'); await page.select('#home', 'CAN'); await page.click('#colours [title=Teal]'); await page.click('#save'); await page.waitForFunction(() => document.querySelector('#said').textContent === 'Saved.'); });
await step('finish a campaign', async () => {
  await page.goto(url + '/'); await page.waitForSelector('body.ready');
  if (await page.$eval('#who', e => e.value) !== 'Canada') throw new Error('home country not used');
  await page.click('#pick button');
  await page.evaluate(() => { for (let i = 0; i < 40 && !document.querySelector('#act').hidden; i++) document.querySelector('#attack').click(); });
  await page.waitForFunction(() => /in your service record/.test(document.querySelector('#said').textContent));
});
await step('see it all again after signing out and in', async () => {
  await page.goto(url + '/account'); await open(); await page.$eval('#signout', e => e.click()); await page.waitForFunction(() => location.pathname === '/');
  await enter(false);
  const got = await page.evaluate(() => [document.querySelectorAll('#rows tr').length, document.querySelector('#motto').value, document.querySelector('#colours input:checked').value].join());
  if (got !== '1,Test only,teal') throw new Error(got);
});
await step('delete the account', async () => { await page.$eval('#delete', e => e.click()); await page.click('dialog [value=delete]'); await page.waitForFunction(() => location.pathname === '/'); });
await step('it is gone', async () => { await page.goto(url + '/signin', { waitUntil: 'networkidle0' }); await page.type('#username', name); await page.type('#password', password); await page.click('#go'); await page.waitForFunction(() => /do not match/.test(document.querySelector('#said').textContent)); });
await browser.close();
if (!process.exitCode) console.log('LIVE PASSED');
