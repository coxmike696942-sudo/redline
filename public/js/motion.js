// Scrolling is the game's clock: scenes tied to the scroll position, and the calendar along the bottom edge.
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const pins = matchMedia('(prefers-reduced-motion: no-preference) and (min-height: 34rem)');      // the same line as in style.css
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const part = (p, a, b) => clamp((p - a) / (b - a));
export const ease = t => t * t * (3 - 2 * t);

const scenes = []; let ticking = false, was = 0, vh = innerHeight;
// how far a scene is: `pin` while it is held on the screen, `enter` until its top reaches the top, `rise` while it comes in whole, `pass` until it has left
const HOW = {
  pin: (y, s) => (y - s.top) / Math.max(1, s.tall - vh),
  enter: (y, s) => (y + vh - s.top) / vh,
  rise: (y, s) => (y + vh - s.top) / Math.max(1, s.tall),
  pass: (y, s) => (y + vh - s.top) / (vh + s.tall),
};
const measure = () => { vh = innerHeight; for (const s of scenes) { const b = s.el.getBoundingClientRect(); s.top = b.top + scrollY; s.tall = b.height; } };

export function scene(el, how, act) {
  const s = { el, how, act, p: -1 }; scenes.push(s); measure(); wake(); return s;
}
export const again = () => { for (const s of scenes) s.p = -1; wake(); };
function wake() { if (!ticking) { ticking = true; was = 0; requestAnimationFrame(tick); } }
function tick(t) {
  const dt = Math.min(.05, was ? (t - was) / 1000 : .016); was = t; let more = false;
  for (const s of scenes) {
    const to = clamp(HOW[s.how](scrollY, s)); if (to === s.p) continue;
    // a long jump lands near the place and glides the rest
    if (s.p >= 0 && Math.abs(to - s.p) > .25) s.p = to - Math.sign(to - s.p) * .25;
    // a short glide behind the wheel; the first look and calm visitors get the real place at once
    s.p = s.p < 0 || calm.matches || Math.abs(to - s.p) < .0004 ? to : s.p + (to - s.p) * (1 - Math.exp(-dt * 9));
    if (s.p !== to) more = true; s.act(s.p);
  }
  if (more) requestAnimationFrame(tick); else ticking = false;
}
addEventListener('scroll', wake, { passive: true });
addEventListener('resize', () => { measure(); again(); });
pins.addEventListener('change', () => { measure(); again(); });
new ResizeObserver(() => { measure(); wake(); }).observe(document.body);

/* ---------- the year ---------- */
export function year(bar, last) {
  const line = bar.querySelector('i'), flag = bar.querySelector('b'), day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const end = () => Math.max(1, last.getBoundingClientRect().top + scrollY - innerHeight);
  // the whole page is 2026; the last section winds it back to the first of January
  scene(document.body, 'pin', at => {
    const y = at * (document.body.offsetHeight - innerHeight), stop = end(), shown = clamp(y / stop) * (1 - ease(clamp((y - stop) / (innerHeight * .75))));
    line.style.transform = `scaleX(${shown})`; flag.style.left = shown * 100 + '%'; flag.style.translate = `${-shown * 100}% 0`;
    flag.textContent = day.format(Date.UTC(2026, 0, 1 + Math.round(shown * 364)));
  });
  const go = e => scrollTo({ top: clamp(e.clientX / innerWidth) * end(), behavior: 'instant' });
  bar.onpointerdown = e => { bar.setPointerCapture(e.pointerId); bar.classList.add('held'); go(e); };
  bar.onpointermove = e => { if (bar.classList.contains('held')) go(e); };
  bar.onpointerup = bar.onpointercancel = () => bar.classList.remove('held');
}
