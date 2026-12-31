// The world map: 1,734 provinces drawn by the graphics card, with names and pencil marks on a sheet above it.
export const W = 4096, H = 2051;

const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;
const FRAG = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D ids, relief, lut;
uniform vec2 view, cam; uniform float zoom, dpr; uniform float own, hover;
out vec4 o;
int idAt(ivec2 p){
  if (p.y < 0 || p.y >= ${H}) return 0;
  vec2 v = texelFetch(ids, ivec2(((p.x % ${W}) + ${W}) % ${W}, p.y), 0).rg * 255.;
  return int(v.x + .5) + 256 * int(v.y + .5);
}
void main(){
  vec2 px = vec2(gl_FragCoord.x, view.y - gl_FragCoord.y);
  vec2 p = cam + (px - view * .5) / zoom;
  float s = max(1., 1.7 / zoom);                 // the spacing of the four samples, in map pixels
  vec2 q = p / s - .5, b = floor(q), t = q - b;
  int id[4]; float w[4]; vec4 c[4]; vec4 m[4];
  for (int i = 0; i < 4; i++) {
    vec2 k = vec2(i & 1, i >> 1);
    id[i] = idAt(ivec2(floor((b + k + .5) * s)));
    w[i] = mix(1. - t.x, t.x, k.x) * mix(1. - t.y, t.y, k.y);
    c[i] = texelFetch(lut, ivec2(id[i], 0), 0);
    m[i] = texelFetch(lut, ivec2(id[i], 1), 0);
  }
  int best = 0; float top = 0., topProv = 0.; bool line = false;
  for (int i = 0; i < 4; i++) {
    float o = 0., pr = 0.;
    for (int j = 0; j < 4; j++) { if (m[j].xy == m[i].xy) o += w[j]; if (id[j] == id[i]) pr += w[j]; }
    if (o + pr * .001 > top) { top = o + pr * .001; best = i; topProv = pr; }
  }
  float px1 = s * zoom;                            // screen pixels per unit of weight, about
  float edge = (min(top, 1.) - .5) * px1, inner = (topProv - .5) * px1;
  float far = texture(relief, vec2(p.x / ${W}., p.y / ${H}.)).r;
  bool red = false;
  for (int i = 0; i < 4; i++) red = red || (own >= 0. && abs(m[i].x * 255. + m[i].y * 65280. - own) < .5);
  vec3 ink = vec3(.03, .02, .02), pencil = vec3(1., .275, .196);
  bool ours = own >= 0. && abs(m[best].x * 255. + m[best].y * 65280. - own) < .5;
  vec3 col;
  if (id[best] == 0) {
    col = mix(vec3(.022, .045, .06), vec3(.075, .15, .18), smoothstep(.2, .62, far));
  } else {
    col = c[best].rgb; float grey = dot(col, vec3(.33));
    col = mix(vec3(grey), col, ours ? 1. : .6) * (ours ? .95 : .56);
    col *= .30 + far * 1.35;
    if (float(id[best]) == hover) col = mix(col, vec3(1.), .28);
    if (m[best].z > .25) {                          // taken or claimed land: pencil hatching
      float h = abs(fract((px.x + px.y) / (7. * dpr)) - .5) * 7. * dpr;
      vec3 tone = m[best].z > .75 ? pencil : vec3(.45, .68, 1.);
      col = mix(col, tone, (1. - smoothstep(.45 * dpr, 1.1 * dpr, h)) * .75);
    }
    col = mix(col, ink, (1. - smoothstep(0., .8 * dpr, inner)) * (topProv < .999 ? 1. : 0.) * smoothstep(.55, 2., zoom / dpr) * .34);
  }
  if (top < .999) {
    float thick = (red ? 2.3 : .8) * dpr;
    float a = 1. - smoothstep(thick * .55, thick * .55 + dpr, edge);
    col = mix(col, red ? pencil : ink, a * (red ? 1. : id[best] == 0 ? .5 : .8));
  }
  if (p.y < 0. || p.y > ${H}.) col = vec3(.02, .035, .045);
  o = vec4(col, 1.);
}`;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hex = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export async function inflate(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('map data ' + r.status);
  return new Response(r.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
}

export class WarMap {
  constructor(canvas, sheet, world, ids, relief) {
    Object.assign(this, { canvas, sheet, world, ids });
    this.ctx = sheet.getContext('2d');
    this.cam = { x: 3150, y: 860, z: 1 };
    this.owners = world.provs.map(p => (p ? p[1] : -1));
    this.marks = new Uint8Array(world.provs.length);
    this.colours = world.countries.map(c => hex(c[4]));
    this.names = world.countries.map(c => c[1]);
    this.now = new Float32Array(world.provs.length * 3);
    this.own = -1; this.hover = 0; this.arrows = []; this.awake = true; this.inset = [0, 0, 0, 0];
    this.listeners = {};
    this.area = new Uint32Array(world.provs.length);
    for (let i = 0; i < ids.length; i++) this.area[ids[i]]++;
    world.provs.forEach((p, i) => p && this.now.set(this.colours[p[1]], i * 3));
    this._gl(relief); this._hands();
    this.place();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  on(name, f) { this.listeners[name] = f; return this; }

  _gl(relief) {
    const gl = this.gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) throw new Error('no WebGL 2');
    const prog = gl.createProgram();
    for (const [kind, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(kind); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, 'a'); gl.vertexAttribPointer(gl.getAttribLocation(prog, 'a'), 2, gl.FLOAT, false, 0, 0);
    this.u = Object.fromEntries(['view', 'cam', 'zoom', 'dpr', 'own', 'hover'].map(n => [n, gl.getUniformLocation(prog, n)]));
    const tex = (unit, name, filter) => {
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? filter : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(gl.getUniformLocation(prog, name), unit);
    };
    tex(0, 'ids', gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, W, H, 0, gl.RG, gl.UNSIGNED_BYTE, new Uint8Array(this.ids.buffer));
    tex(1, 'relief', gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, relief);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    tex(2, 'lut', gl.NEAREST);
    this.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); location.hash || this.listeners.lost?.(); });
    this._table();
  }

  _table() {
    const gl = this.gl, n = this.world.provs.length, d = this.tableData ||= new Uint8Array(n * 8);
    let moving = false;
    for (let i = 1; i < n; i++) {
      const o = this.owners[i]; if (o < 0) continue;
      const want = this.colours[o];
      for (let k = 0; k < 3; k++) {
        const j = i * 3 + k, gap = want[k] - this.now[j];
        if (Math.abs(gap) > .8) { this.now[j] += calm.matches ? gap : gap * .14; moving = true; } else this.now[j] = want[k];
        d[i * 4 + k] = this.now[j];
      }
      d[i * 4 + 3] = 255;
      const m = (n + i) * 4; d[m] = (o + 1) & 255; d[m + 1] = (o + 1) >> 8; d[m + 2] = this.marks[i]; d[m + 3] = 255;
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
    this.fading = moving;
  }

  // who holds what: an array of country indexes by province
  show(owners, { own = -1, marks = null, names = null, colours = null } = {}) {
    this.owners = owners; this.own = own;
    this.marks.fill(0); if (marks) for (const [i, v] of marks) this.marks[i] = v;
    this.names = this.world.countries.map(c => c[1]); this.colours = this.world.countries.map(c => hex(c[4]));
    if (names) for (const [i, n] of names) this.names[i] = n;
    if (colours) for (const [i, c] of colours) this.colours[i] = hex(c);
    this.fading = true; this.place(); this.wake();
  }

  // where each country's name goes: the middle of its land, on its own ground
  place() {
    const sum = new Map();
    this.world.provs.forEach((p, i) => {
      if (!p) return;
      const o = this.owners[i], a = this.area[i] || 1; let s = sum.get(o);
      if (!s) sum.set(o, s = { a: 0, big: 0, list: [] });
      s.list.push([p[2], p[3], a]); s.a += a; if (a > s.big) { s.big = a; s.x0 = p[2]; s.y0 = p[3]; }
    });
    this.labels = [];
    for (const [o, s] of sum) {
      const reach = Math.max(90, Math.sqrt(s.a) * 1.1); let x = 0, y = 0, a = 0, xx = 0;
      for (const [px, py, pa] of s.list) if (Math.hypot(px - s.x0, py - s.y0) < reach) { x += px * pa; y += py * pa; a += pa; }
      x /= a; y /= a;
      for (const [px, py, pa] of s.list) if (Math.hypot(px - s.x0, py - s.y0) < reach) xx += (px - x) ** 2 * pa;
      this.labels.push({ o, x, y, a: s.a, wide: Math.max(Math.sqrt(xx / a) * 3, Math.sqrt(a) * .95) });
    }
    this.labels.sort((p, q) => q.a - p.a);
  }

  resize() {
    const r = this.canvas.getBoundingClientRect(); this.w = r.width; this.h = r.height; this.dpr = Math.min(devicePixelRatio || 1, 2);
    for (const c of [this.canvas, this.sheet]) { c.width = Math.round(this.w * this.dpr); c.height = Math.round(this.h * this.dpr); }
    this._bound(); this.draw();
  }
  wake() { if (!this.ticking && this.awake) { this.ticking = true; requestAnimationFrame(t => this._tick(t)); } }
  sleep(on) { this.awake = !on; if (!on) this.wake(); }

  _tick(t) {
    this.ticking = false;
    if (!this.awake) return;
    let more = false;
    if (this.flight) {
      const f = this.flight; f.t0 ??= t; const k = clamp((t - f.t0) / f.ms, 0, 1), e = 1 - (1 - k) ** 4;
      const dip = 1 - f.dip * Math.sin(Math.PI * e);
      this.cam.x = f.a.x + f.dx * e; this.cam.y = f.a.y + (f.b.y - f.a.y) * e; this.cam.z = f.a.z * (f.b.z / f.a.z) ** e * dip;
      if (k < 1) more = true; else { this.flight = null; this._bound(); }
    }
    if (this.fading) { this._table(); more ||= this.fading; }
    for (const a of this.arrows) if (a.k < 1) { a.k = calm.matches ? 1 : Math.min(1, a.k + .022); more = true; }
    this.draw(); if (more) this.wake();
  }

  // `at` is centred in the part of the screen no panel covers
  fly(x, y, z, ms = 1500) {
    const [l, t, r, b] = this.inset;
    const to = { x: x - (l - r) / 2 / z, y: y - (t - b) / 2 / z, z };
    let dx = to.x - this.cam.x; dx -= Math.round(dx / W) * W;
    if (calm.matches || ms === 0) { this.flight = null; Object.assign(this.cam, to); this._bound(); this.draw(); return; }
    const far = Math.hypot(dx, to.y - this.cam.y) * Math.min(z, this.cam.z) / Math.max(this.w, 1);
    this.flight = { a: { ...this.cam }, b: to, dx, ms, dip: clamp((far - .6) * .3, 0, .45) }; this.wake();
  }
  // the zoom that fits a set of provinces
  frame(list, ms, most = 6) {
    const pts = list.map(i => this.world.provs[i]).filter(Boolean); if (!pts.length) return;
    const mid = pts.reduce((a, p) => (this.area[pts.indexOf(p)] > 0, a + p[2]), 0) / pts.length;
    const xs = pts.map(p => p[2] - Math.round((p[2] - mid) / W) * W).sort((a, b) => a - b), ys = pts.map(p => p[3]).sort((a, b) => a - b);
    const cut = xs.length > 12 ? Math.floor(xs.length * .04) : 0;      // distant islands do not set the view
    const x0 = xs[cut], x1 = xs[xs.length - 1 - cut], y0 = ys[cut], y1 = ys[ys.length - 1 - cut], [l, t, r, b] = this.inset;
    const z = clamp(Math.min((this.w - l - r) / (x1 - x0 + 90), (this.h - t - b) / (y1 - y0 + 90)), this.w / W, most);
    this.fly((x0 + x1) / 2, (y0 + y1) / 2, z, ms);
  }
  zoomBy(k, cx = this.w / 2, cy = this.h / 2, ms = 0) {
    const z = clamp(this.cam.z * k, this._least(), 12), x = this.cam.x + (cx - this.w / 2) / this.cam.z, y = this.cam.y + (cy - this.h / 2) / this.cam.z;
    const to = { x: x - (cx - this.w / 2) / z, y: y - (cy - this.h / 2) / z, z };
    if (ms && !calm.matches) this.flight = { a: { ...this.cam }, b: to, dx: to.x - this.cam.x, ms, dip: 0 }; else { this.flight = null; Object.assign(this.cam, to); }
    this._bound(); this.wake();
  }
  _least() { return Math.max(this.h / H, this.w / W * .9); }
  _bound() {
    if (this.flight) return;
    const c = this.cam; c.z = clamp(c.z, this._least(), 12);
    const half = this.h / 2 / c.z; c.y = half * 2 >= H ? H / 2 : clamp(c.y, half, H - half); c.x = ((c.x % W) + W) % W;
  }

  toScreen(x, y) { let dx = x - this.cam.x; dx -= Math.round(dx / W) * W; return [this.w / 2 + dx * this.cam.z, this.h / 2 + (y - this.cam.y) * this.cam.z]; }
  provAt(sx, sy) {
    const x = Math.floor(this.cam.x + (sx - this.w / 2) / this.cam.z), y = Math.floor(this.cam.y + (sy - this.h / 2) / this.cam.z);
    const get = (a, b) => (b < 0 || b >= H ? 0 : this.ids[b * W + ((a % W) + W) % W]);
    if (get(x, y)) return get(x, y);
    const near = Math.ceil(9 / this.cam.z);            // small islands forgive a near miss
    for (let r = 1; r <= near; r++) for (const [a, b] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]]) if (get(x + a, y + b)) return get(x + a, y + b);
    return 0;
  }

  draw() {
    const { gl, u, cam, dpr } = this; if (!this.w) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.view, this.canvas.width, this.canvas.height); gl.uniform2f(u.cam, cam.x, cam.y);
    gl.uniform1f(u.zoom, cam.z * dpr); gl.uniform1f(u.dpr, dpr); gl.uniform1f(u.own, this.own < 0 ? -1 : this.own + 1); gl.uniform1f(u.hover, this.hover);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this._names(); this.listeners.move?.(cam);
  }

  _names() {
    const g = this.ctx, z = this.cam.z; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.w, this.h);
    g.lineJoin = 'round'; g.textBaseline = 'middle';
    for (const a of this.arrows) this._arrow(g, a);
    const taken = []; const free = b => { for (const t of taken) if (b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]) return false; taken.push(b); return true; };
    g.textAlign = 'center';
    for (const l of this.labels) {
      const [x, y] = this.toScreen(l.x, l.y); if (x < -200 || y < -60 || x > this.w + 200 || y > this.h + 60) continue;
      const word = this.names[l.o].toUpperCase(), size = Math.min(l.wide * z / (word.length * .82), 64, Math.sqrt(l.a) * z * .42);
      if (size < 9.5) continue;
      g.font = `${size}px Marcellus, serif`; const gap = size * .16; if ('letterSpacing' in g) g.letterSpacing = gap + 'px';
      const w = g.measureText(word).width; if (!free([x - w / 2, y - size * .6, x + w / 2, y + size * .6])) continue;
      g.lineWidth = Math.max(2.5, size * .14); g.strokeStyle = 'rgba(8,6,6,.6)'; g.strokeText(word, x + gap / 2, y);
      g.fillStyle = l.o === this.own ? '#fff' : '#e9e0d2'; g.fillText(word, x + gap / 2, y);
    }
    if ('letterSpacing' in g) g.letterSpacing = '0px';
    if (z < 1.5) return;
    const least = z > 7 ? 1e5 : z > 4.5 ? 4e5 : z > 2.6 ? 1.2e6 : 3.5e6;
    g.font = '600 14px "Barlow Condensed", sans-serif'; g.textAlign = 'left'; g.lineWidth = 3;
    for (const [name, cx, cy, pop, cap] of this.world.cities) {
      if (pop < least && !(cap && z > 2.4)) continue;
      const [x, y] = this.toScreen(cx, cy); if (x < 0 || y < 0 || x > this.w || y > this.h) continue;
      const w = g.measureText(name).width; if (!free([x - 5, y - 8, x + w + 9, y + 8])) continue;
      g.fillStyle = cap ? '#e8c181' : '#f3ece0'; g.strokeStyle = 'rgba(8,6,6,.8)'; g.beginPath();
      if (cap) g.rect(x - 3.5, y - 3.5, 7, 7); else g.arc(x, y, 2.6, 0, 7);
      g.stroke(); g.fill(); g.strokeText(name, x + 8, y); g.fillText(name, x + 8, y);
    }
  }

  // a line of advance, as a staff officer draws it: thin at the tail, a broad head
  _arrow(g, a) {
    const [x0, y0] = this.toScreen(...a.from), [x2, y2] = this.toScreen(...a.to), len = Math.hypot(x2 - x0, y2 - y0); if (len < 8) return;
    const nx = -(y2 - y0) / len, ny = (x2 - x0) / len, bend = a.bend ?? .16, x1 = (x0 + x2) / 2 + nx * len * bend, y1 = (y0 + y2) / 2 + ny * len * bend;
    const wide = clamp(len * .075, 5, 22), end = 1 - (1 - a.k) ** 3, L = [], R = [], n = 28; let tip, dir;
    for (let i = 0; i <= n; i++) {
      const t = i / n * end, q = 1 - t, x = q * q * x0 + 2 * q * t * x1 + t * t * x2, y = q * q * y0 + 2 * q * t * y1 + t * t * y2;
      let dx = 2 * q * (x1 - x0) + 2 * t * (x2 - x1), dy = 2 * q * (y1 - y0) + 2 * t * (y2 - y1); const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
      const h = wide * (.25 + .55 * t); if (i / n <= .86) { L.push([x - dy * h, y + dx * h]); R.unshift([x + dy * h, y - dx * h]); } tip = [x, y]; dir = [dx, dy];
    }
    const [bx, by] = L[L.length - 1], [cx, cy] = R[0], hw = wide * 1.5, mx = (bx + cx) / 2, my = (by + cy) / 2;
    g.beginPath(); L.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
    g.lineTo(mx - dir[1] * hw, my + dir[0] * hw); g.lineTo(...tip); g.lineTo(mx + dir[1] * hw, my - dir[0] * hw); R.forEach(p => g.lineTo(...p)); g.closePath();
    const tone = a.blue ? '115,173,255' : '255,70,50'; g.fillStyle = `rgba(${tone},.42)`; g.strokeStyle = `rgba(${tone},.95)`; g.lineWidth = 2; g.fill(); g.stroke();
  }

  _hands() {
    const el = this.canvas, held = new Map(); let moved = 0, span = 0;
    const at = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); held.set(e.pointerId, at(e)); moved = 0; span = 0; });
    el.addEventListener('pointermove', e => {
      const p = at(e), old = held.get(e.pointerId);
      if (!old) { const id = this.provAt(...p); if (id !== this.hover) { this.hover = id; this.wake(); } this.listeners.hover?.(id, ...p); return; }
      held.set(e.pointerId, p);
      if (held.size === 2) {
        const [a, b] = [...held.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (span) this.zoomBy(d / span, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); span = d; moved = 99; return;
      }
      moved += Math.hypot(p[0] - old[0], p[1] - old[1]); if (moved < 5) return;
      this.flight = null; this.cam.x -= (p[0] - old[0]) / this.cam.z; this.cam.y -= (p[1] - old[1]) / this.cam.z; this._bound(); this.wake(); el.classList.add('held'); this.listeners.hover?.(0);
    });
    const up = e => { if (held.delete(e.pointerId) && e.type === 'pointerup' && moved < 5) this.listeners.pick?.(this.provAt(...at(e)), ...at(e)); el.classList.remove('held'); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { this.hover = 0; this.listeners.hover?.(0); this.wake(); });
    el.addEventListener('wheel', e => { if (!e.ctrlKey && !this.wheel) return; e.preventDefault(); this.zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016)), ...at(e)); }, { passive: false });
  }

  picture() {                                         // the map as it stands, for saving
    this.draw(); const c = document.createElement('canvas'); c.width = this.canvas.width; c.height = this.canvas.height;
    const g = c.getContext('2d'); g.drawImage(this.canvas, 0, 0); g.drawImage(this.sheet, 0, 0); return c;
  }
}
