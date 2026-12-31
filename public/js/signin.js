import { db } from './session.js';

const said = document.querySelector('#said');
const buttons = document.querySelectorAll('[data-provider]');

const { data } = await db.auth.getSession();
if (data.session) location.replace('/account');

if (new URLSearchParams(location.search).has('failed')) said.textContent = 'Sign-in was not finished. Choose Google or Discord to try again.';

for (const button of buttons) {
  button.disabled = false;
  button.onclick = async () => {
    for (const b of buttons) b.disabled = true;
    said.textContent = `Opening ${button.dataset.name}…`;
    const { error } = await db.auth.signInWithOAuth({
      provider: button.dataset.provider,
      options: { redirectTo: location.origin + '/account' },
    });
    if (error) {
      said.textContent = `${button.dataset.name} could not be reached. Check your connection and try again.`;
      for (const b of buttons) b.disabled = false;
    }
  };
}
// coming back with the browser's Back button must not leave the buttons switched off
addEventListener('pageshow', e => { if (e.persisted) { said.textContent = ''; for (const b of buttons) b.disabled = false; } });
