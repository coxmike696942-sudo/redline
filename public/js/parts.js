// Pieces used both while setting up and on the account page: picture, privacy switches, two-step sign-in.
import { db, el } from './session.js';

/* ---------- a picture: cut square, made small, kept in the profile ---------- */

async function shrink(source) {
  const s = Math.min(source.width, source.height), c = el('canvas', { width: 192, height: 192 }), g = c.getContext('2d');
  g.fillStyle = '#1c1716'; g.fillRect(0, 0, 192, 192); g.imageSmoothingQuality = 'high';
  g.drawImage(source, (source.width - s) / 2, (source.height - s) / 2, s, s, 0, 0, 192, 192);
  for (let q = .88; q > .2; q -= .12) { const out = c.toDataURL('image/jpeg', q); if (out.length <= 40000) return out; }
  throw new Error('too detailed');
}

// value: { picture, avatar }. `avatar` is a country whose flag stands in for a picture.
export function pictureChooser(box, value, photo, countries, changed = () => {}) {
  const face = el('img', { className: 'face', alt: 'Your picture' }), note = el('p', { className: 'small', role: 'status' });
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true });
  const flags = el('select', { ariaLabel: 'Use a flag instead' }, new Option('Use a flag instead…', ''), ...countries.map(([code, name]) => new Option(name, code)));
  const show = () => { face.src = value.picture || (value.avatar ? `/flags/${value.avatar}.webp` : '/favicon.svg'); flags.value = value.picture ? '' : value.avatar || ''; none.hidden = !value.picture && !value.avatar; };
  const set = (picture, avatar, text = '') => { value.picture = picture; value.avatar = avatar; note.textContent = text; show(); changed(); };
  file.onchange = async () => {
    const f = file.files[0]; file.value = ''; if (!f) return;
    try { set(await shrink(await createImageBitmap(f)), null); }
    catch { note.textContent = 'We couldn’t open that file. Try a JPEG or PNG.'; }
  };
  const buttons = [el('button', { type: 'button', className: 'btn red', textContent: 'Choose a picture', onclick: () => file.click() })];
  if (photo) buttons.push(el('button', { type: 'button', className: 'link', textContent: 'Use the one from my sign-in', onclick: async () => {
    const i = new Image(); i.crossOrigin = 'anonymous'; i.referrerPolicy = 'no-referrer'; i.src = photo;
    try { await i.decode(); set(await shrink(i), null); } catch { note.textContent = 'That picture couldn’t be fetched. Choose one from your computer instead.'; }
  } }));
  const none = el('button', { type: 'button', className: 'link', textContent: 'No picture', onclick: () => set(null, null) });
  flags.onchange = () => set(null, flags.value || null);
  box.replaceChildren(el('div', { className: 'asrow' }, face, el('div', { className: 'stack', style: 'justify-items:start;flex:1 1 13rem' }, el('div', { className: 'row' }, ...buttons, none), flags)), file, note);
  show();
}

/* ---------- privacy ---------- */

const SWITCHES = [
  ['show_picture', 'Show my picture to people I play with', 'They’ll only see your name if this is off.'],
  ['show_country', 'Show my home country', 'On your player page and to whoever hosts the game.'],
  ['public_page', 'Give me a public page', 'Anyone with the link can see your card and how your campaigns went.'],
  ['keep_record', 'Keep my campaigns', 'Campaigns you finish on the front page go in your record.'],
];
export function switches(box, value, changed = () => {}) {
  box.replaceChildren(...SWITCHES.map(([key, name, what]) => {
    const input = el('input', { type: 'checkbox', checked: value[key], name: key });
    input.onchange = () => { value[key] = input.checked; changed(key, input); };
    return el('label', { className: 'switch' }, input, el('span', { textContent: name }), el('span', { className: 'small', textContent: what }));
  }));
}

/* ---------- two-step sign-in with an authenticator app ---------- */

export async function twoStep(box, changed = () => {}) {
  const note = el('p', { role: 'status' }), say = t => { note.textContent = t; };
  const button = (text, look, onclick) => el('button', { type: 'button', className: look, textContent: text, onclick });
  const failed = 'That didn’t work. Check your connection and try again.';
  const { data: list, error } = await db.auth.mfa.listFactors();
  if (error) { box.replaceChildren(el('p', { textContent: 'We couldn’t check this just now. Reload the page to try again.' })); return; }
  const on = list.totp[0];

  const recovery = async lead => {
    const { data: code, error } = await db.rpc('new_recovery_code');
    if (error) { say('We couldn’t make a recovery code. Try again.'); return; }
    box.replaceChildren(el('p', { textContent: lead }), el('p', { className: 'secret', id: 'recovery', textContent: code, style: 'font-size:1.7rem;color:var(--brass);margin:1rem 0' }),
      el('div', { className: 'row' }, button('Copy it', 'btn red', async e => { await navigator.clipboard.writeText(code); e.target.textContent = 'Copied'; }), button('I’ve written it down', 'link', () => twoStep(box, changed))));
  };

  if (on) {
    box.replaceChildren(el('p', { textContent: 'It’s on. Signing in takes your authenticator app as well.' }),
      el('div', { className: 'row', style: 'margin-top:1rem' }, button('Get a new recovery code', 'btn red', () => recovery('Your old recovery code no longer works. This is the new one:')),
        button('Turn it off', 'link', async () => { const { error } = await db.auth.mfa.unenroll({ factorId: on.id }); if (error) { say(failed); return; } await db.auth.refreshSession(); await twoStep(box, changed); changed(false); })), note);
    return;
  }
  box.replaceChildren(el('p', { textContent: 'If somebody gets hold of your password, they still can’t get in without your phone. You’ll need an authenticator app like Google Authenticator, Authy or 1Password.' }),
    el('div', { className: 'row', style: 'margin-top:1rem' }, button('Set it up', 'btn red', async () => {
      for (const old of list.all.filter(f => f.status !== 'verified')) await db.auth.mfa.unenroll({ factorId: old.id });      // tries that were never finished
      const { data, error } = await db.auth.mfa.enroll({ factorType: 'totp', issuer: 'Redline', friendlyName: 'Redline ' + Date.now().toString(36) });
      if (error) { say(failed); return; }
      const qr = data.totp.qr_code, svg = qr.indexOf('<svg'), src = svg >= 0 ? URL.createObjectURL(new Blob([qr.slice(svg)], { type: 'image/svg+xml' })) : qr;
      const digits = el('input', { className: 'digits', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, id: 'newDigits' });
      let busy = false;
      const verify = async () => {
        if (busy) return; busy = true; say('Checking…');
        const { error } = await db.auth.mfa.challengeAndVerify({ factorId: data.id, code: digits.value }); busy = false;
        if (error) { say('That code isn’t right. Try the one showing now.'); digits.select(); return; }
        changed(true); await recovery('It’s on. Write this recovery code down and keep it somewhere safe. It’s the only way back in if you lose your phone, and we’ll only show it once:');
      };
      digits.oninput = () => { digits.value = digits.value.replace(/\D/g, ''); if (digits.value.length === 6) verify(); };
      digits.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); verify(); } };
      box.replaceChildren(el('p', { textContent: 'Scan this with your authenticator app, then type the six digits it shows.' }),
        el('div', { className: 'asrow', style: 'margin:1.2rem 0' }, el('img', { className: 'qr', src, alt: 'QR code for your authenticator app' }), el('div', { style: 'flex:1 1 12rem' }, el('p', { className: 'small', textContent: 'Can’t scan it? Type this in:' }), el('p', { className: 'secret', textContent: data.totp.secret }))),
        el('label', { htmlFor: 'newDigits', textContent: 'Six digits' }), digits, note);
      digits.focus();
    })), note);
}
