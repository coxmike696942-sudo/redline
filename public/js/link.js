// The game opened this page with a code. Whoever is signed in here says whether it is theirs.
import { db, NAMES, enter, goLater, arrived, needsCode, withProvider, useAnother } from './session.js';

const $ = s => document.querySelector(s);
const query = new URLSearchParams(location.search), code = (query.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), way = query.get('with');
const finish = (title, text) => { arrived(); $('#ask').hidden = true; $('#loading').hidden = true; $('#done').hidden = false; $('#doneTitle').textContent = title; $('#doneText').textContent = text; $('#doneTitle').focus(); };

try {
  if (code.length !== 8) finish('That link isn’t complete', 'Go back to the game and choose how to sign in again. It’ll open a fresh page.');
  else {
    goLater(`/link?code=${code}`);
    const { data: { session } } = await db.auth.getSession();
    if (!session && NAMES[way]) {
      $('#loading').textContent = `Opening ${NAMES[way]}…`;
      const { error } = await withProvider(way);
      if (error) throw error;
    } else {
      const { profile } = await enter('link');
      $('#code').textContent = `${code.slice(0, 4)}-${code.slice(4)}`;
      $('#as').textContent = `${profile.display_name} (@${profile.username})`;
      const face = profile.picture || (profile.avatar && `/flags/${profile.avatar}.webp`);
      if (face) { $('#face').src = face; $('#face').hidden = false; }
      $('#yes').onclick = async () => {
        $('#yes').disabled = true;
        const { data: ok, error } = await db.rpc('link_approve', { code });
        $('#yes').disabled = false;
        if (error) { if (await needsCode()) location.replace('/signin?step=2'); else $('#said').textContent = 'That didn’t work. Check your connection and try again.'; return; }
        if (ok) finish('You’re in', 'Go back to the game. It’ll sign itself in within a couple of seconds, and you can close this page.');
        else finish('That code has run out', 'Codes last fifteen minutes and work once. Go back to the game and choose how to sign in again.');
      };
      $('#no').onclick = () => finish('Good call', 'Nothing was signed in. If you didn’t start this from your own game, just close the page.');
      $('#other').onclick = useAnother;
      $('#loading').hidden = true; $('#ask').hidden = false;
    }
  }
} catch (e) { console.error(e); $('#loading').textContent = 'That didn’t work. Check your connection and reload the page.'; }
