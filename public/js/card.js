// The player's card, drawn on a canvas: the same picture is shown on the account page and saved as a file.
export const COLOURS = { red: '#c22718', blue: '#2250a0', ink: '#16222b', forest: '#2c5a3a', ochre: '#8a5c0c', plum: '#5d2f63', teal: '#1b666e', slate: '#4a5a66' };
export const PATTERNS = { contours: 'Contours', grid: 'Grid', stripes: 'Stripes', rays: 'Rays', plain: 'Plain' };
const RANKS = [[0, 'Recruit'], [10, 'Lieutenant'], [40, 'Captain'], [100, 'Major'], [250, 'Colonel'], [500, 'General'], [1000, 'Marshal']];

// the rank earned by provinces gained in all campaigns, and what the next one takes
export function rank(gained) {
  const at = RANKS.findLastIndex(([n]) => gained >= n);
  return { name: RANKS[Math.max(at, 0)][1], next: RANKS[at + 1] };
}

function ground(g, w, h, pattern) {
  g.strokeStyle = g.fillStyle = 'rgb(255 255 255 / .11)';
  g.lineWidth = 3;
  if (pattern === 'grid') { g.beginPath(); for (let x = 50; x < w; x += 50) { g.moveTo(x, 0); g.lineTo(x, h); } for (let y = 50; y < h; y += 50) { g.moveTo(0, y); g.lineTo(w, y); } g.stroke(); }
  if (pattern === 'stripes') for (let x = -h; x < w; x += 90) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + h, 0); g.lineTo(x + h + 38, 0); g.lineTo(x + 38, h); g.fill(); }
  if (pattern === 'rays') for (let k = 0; k < 24; k += 2) { g.beginPath(); g.moveTo(w * .82, h * .3); g.arc(w * .82, h * .3, w * 1.3, k * Math.PI / 12, (k + 1) * Math.PI / 12); g.fill(); }
  if (pattern === 'contours') for (let r = 40; r < w; r += 44) {
    g.beginPath();
    for (let a = 0; a <= 6.3; a += .05) { const d = r * (1 + .16 * Math.sin(a * 3 + r / 170) + .07 * Math.sin(a * 5 - r / 90)); g.lineTo(w * .8 + Math.cos(a) * d, h * .32 + Math.sin(a) * d * .8); }
    g.stroke();
  }
}

// text made smaller until it fits
function line(g, text, font, size, x, y, room) {
  do g.font = font.replace('$', size); while (g.measureText(text).width > room && (size -= 2) > 14);
  g.fillText(text, x, y);
}

export async function draw(canvas, { name, motto, colour, pattern, country, rankName, picture, isFlag }) {
  const w = canvas.width = 1000, h = canvas.height = 600, g = canvas.getContext('2d');
  await Promise.all(['900 40px "Big Shoulders Display"', '700 40px "Big Shoulders Display"', '40px Marcellus', '600 40px "Barlow Condensed"'].map(f => document.fonts.load(f)));
  g.fillStyle = COLOURS[colour] || COLOURS.red; g.fillRect(0, 0, w, h);
  ground(g, w, h, pattern);
  const box = [60, 60, 230, 230];
  g.fillStyle = 'rgb(255 255 255 / .16)'; g.fillRect(...box);
  if (picture) {
    const [x, y, s] = box, pw = picture.naturalWidth, ph = picture.naturalHeight, k = isFlag ? s / pw : s / Math.min(pw, ph);
    g.save(); g.beginPath(); g.rect(x, y, s, s); g.clip(); g.drawImage(picture, x + (s - pw * k) / 2, y + (s - ph * k) / 2, pw * k, ph * k); g.restore();
  }
  g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(...box);
  g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  line(g, rankName, '700 $px "Big Shoulders Display"', 58, 330, 122, 600);
  if (country) line(g, country, '600 $px "Barlow Condensed"', 38, 330, 172, 600);
  line(g, name, '900 $px "Big Shoulders Display"', 132, 56, 446, 888);
  if (motto) line(g, motto, '$px Marcellus', 40, 60, 512, 880);
  canvas.setAttribute('aria-label', `Your card: ${name}, ${rankName}${country ? ', ' + country : ''}${motto ? '. ' + motto : ''}`);
}
