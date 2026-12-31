// `day@.3` is 30% of the way through that section, `try@-.5` half a screen before it.
// Pictures of the start page, section by section, at several window sizes: node tools/look.mjs <folder> [1920x950,...]
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';
import { serve } from './serve.mjs';
const out = process.argv[2] || 'shots', sizes = (process.argv[3] || '1920x950,1366x650,2560x1300,1024x768,390x844').split(','), ids = (process.argv[4] || 'top,dive@.25,dive@.5,dive@.66,yours,try@-.5,try,day@.02,day@.21,day@.6,arsenal@-.4,arsenal,unions,desk,friends,call,credits').split(',');
mkdirSync(out, { recursive: true });
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
const server = await serve(0), wait = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'] });
await Promise.all(sizes.map(async s => {
  const [width, height] = s.split('x').map(Number), page = await (await browser.createBrowserContext()).newPage();
  page.on('pageerror', e => console.log(s, e.message));
  await page.setViewport({ width, height, isMobile: width < 700, hasTouch: width < 700 });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForSelector('body.up', { timeout: 60000 }); await wait(2500);
  for (const id of ids) {
    await page.evaluate(name => { const [id, at] = name.split('@'), e = document.getElementById(id) || document.querySelector('.' + id), tall = e.offsetHeight - innerHeight; scrollTo({ top: e.getBoundingClientRect().top + scrollY + (at ? at * (at < 0 ? innerHeight : tall) : 0), behavior: 'instant' }); }, id);
    await wait(900); await page.screenshot({ path: `${out}/${s}-${String(ids.indexOf(id)).padStart(2, '0')}_${id}.jpg`, quality: 70 });
  }
}));
await browser.close(); server.close(); process.exit(0);
