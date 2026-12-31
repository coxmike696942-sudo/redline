// The Earth from the game's title screen: real borders, relief, and city lights on the night side.
import { W, H } from './map.js';

const FRAG = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D ids, relief, lut, lights;
uniform vec2 rect, centre; uniform float radius, lon0, lat0; uniform float chosen, hover; uniform vec3 SUN;
out vec4 o;
const float PI = 3.14159265;
int idAt(ivec2 p){ if (p.y < 0 || p.y >= ${H}) return 0; vec2 v = texelFetch(ids, ivec2(((p.x % ${W}) + ${W}) % ${W}, p.y), 0).rg * 255.; return int(v.x + .5) + 256 * int(v.y + .5); }
float miller(float a){ return 1.25 * log(tan(PI / 4. + .4 * a)); }
void main(){
  vec2 p = (vec2(gl_FragCoord.x, rect.y - gl_FragCoord.y) - centre) / radius; p.y = -p.y;
  float r = length(p), edge = 1.2 / radius;
  if (r > 1. + edge) { o = vec4(.05, .01, .01, .34 * exp(-(r - 1.) * 16.)); o.rgb *= o.a; return; }
  vec2 q = r > 1. ? p / r : p; float z = sqrt(max(0., 1. - dot(q, q)));
  vec3 n = vec3(q, z), w = vec3(n.x, n.y * cos(lat0) + z * sin(lat0), z * cos(lat0) - n.y * sin(lat0));
  float lat = asin(clamp(w.y, -1., 1.)), lon = atan(w.x, w.z) + lon0, K = ${W}. / (2. * PI);
  vec2 px = vec2(mod(lon + PI, 2. * PI) * K, (miller(radians(84.)) - miller(clamp(lat, -1.45, 1.45))) * K);
  float s = max(1., K / radius / max(z, .25)), land = 0., mine = 0., warm = 0., gone = 0.; vec3 paint = vec3(0.); vec2 who[4];
  if (px.y >= 0. && px.y < ${H}.) for (int i = 0; i < 4; i++) {
    int id = idAt(ivec2(floor(px + (vec2(i & 1, i >> 1) - .5) * s)));
    vec4 m = texelFetch(lut, ivec2(id, 1), 0); who[i] = m.xy; if (id == 0) { who[i] = vec2(0.); continue; }
    float c = m.x * 255. + m.y * 65280.; land += .25; paint += texelFetch(lut, ivec2(id, 0), 0).rgb;
    if (abs(c - chosen) < .5) mine += .25; if (abs(c - hover) < .5) warm += .25;
  }
  paint /= max(land * 4., 1.);
  vec2 at = vec2(px.x / ${W}., px.y / ${H}.); float lod = max(0., log2(s)), far = textureLod(relief, at, lod).r;
  float line = float(who[0] != who[3]) + float(who[1] != who[2]);
  vec3 sea = mix(vec3(.012, .022, .03), vec3(.05, .10, .125), smoothstep(.2, .62, far));
  vec3 soil = mix(vec3(dot(paint, vec3(.33))), paint, .62) * (.12 + far * .98);
  vec3 base = mix(sea, soil, land);
  base = mix(base, vec3(.78, .82, .82) * (.5 + far * .5), smoothstep(1.28, 1.42, abs(lat)) * .8);
  vec3 red = vec3(1., .275, .196);
  base = mix(base, red * (.45 + far * .95), mine * .92);
  base = mix(base, vec3(.95, .92, .86) * (.45 + far * .8), warm * (1. - mine) * .85);
  float sun = dot(n, SUN), day = smoothstep(-.16, .42, sun);
  vec3 col = mix(base * mix(vec3(.10, .12, .17), vec3(.5), mine), base * (.34 + 1.05 * max(sun, 0.)), day);
  col = mix(col, vec3(.02), min(line, 1.) * land * .5);
  col += mix(vec3(.0), vec3(.95, .92, .86), 1.) * (mine > .1 && mine < .9 ? .55 : 0.);
  float glow = textureLod(lights, at, max(0., lod - 1.)).r;
  col += vec3(1., .72, .38) * glow * 1.5 * (1. - day);
  col += vec3(.9, .95, 1.) * pow(max(dot(reflect(-SUN, n), vec3(0., 0., 1.)), 0.), 34.) * (1. - land) * .22;
  col += vec3(1., .62, .5) * pow(1. - z, 3.5) * (.12 + .75 * day);
  float a = smoothstep(1. + edge, 1. - edge, r); o = vec4(col * a, a);
}`;
const VERT = '#version 300 es\nin vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const TAU = Math.PI * 2, K = W / TAU, TOP = 1.25 * Math.log(Math.tan(Math.PI / 4 + .4 * 84 * Math.PI / 180));

export class Globe {
  // `place` says where on the canvas the planet sits: { x, y, r } in pixels
  constructor(canvas, world, ids, relief, place) {
    Object.assign(this, { canvas, world, ids, place, lon: -.75, lat: .12, spin: .05, chosen: -1, hover: -1, grown: calm.matches ? 1 : 0, awake: true, listeners: {} });
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true });
    if (!gl) throw new Error('no WebGL 2');
    const prog = gl.createProgram();
    for (const [kind, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(kind); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.bindAttribLocation(prog, 0, 'a'); gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.u = Object.fromEntries(['rect', 'centre', 'radius', 'lon0', 'lat0', 'chosen', 'hover', 'SUN'].map(n => [n, gl.getUniformLocation(prog, n)]));
    const tex = (unit, name, near) => {
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.uniform1i(gl.getUniformLocation(prog, name), unit);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, near ? gl.NEAREST : gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, near ? gl.NEAREST : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, near ? gl.CLAMP_TO_EDGE : gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    tex(0, 'ids', true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, W, H, 0, gl.RG, gl.UNSIGNED_BYTE, new Uint8Array(ids.buffer));
    tex(1, 'relief'); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, relief); gl.generateMipmap(gl.TEXTURE_2D);
    const n = world.provs.length, d = new Uint8Array(n * 8);
    world.provs.forEach((p, i) => { if (!p) return; const c = world.countries[p[1]][4]; d.set([1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16)), i * 4); d.set([(p[1] + 1) & 255, (p[1] + 1) >> 8], (n + i) * 4); });
    tex(2, 'lut', true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
    tex(3, 'lights'); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, this._lights()); gl.generateMipmap(gl.TEXTURE_2D);
    this._hands(); new ResizeObserver(() => this.resize()).observe(canvas); this.resize();
  }
  // falling towards a country: k from 0 (the planet as it hangs in the poster) to 1 (`to`: { x, y, r, lon, lat })
  dive(k, to) { this.fall = k > 0 && to ? { k, to } : null; this.draw(); }
  on(name, f) { this.listeners[name] = f; return this; }

  _lights() {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 1024; const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 1024); g.globalCompositeOperation = 'lighter';
    for (const [, x, y, pop] of this.world.cities) {
      const r = 1.5 + Math.sqrt(pop / 1e6) * 1.5, X = x / 2, Y = y / H * 1024, f = g.createRadialGradient(X, Y, 0, X, Y, r);
      f.addColorStop(0, '#fff'); f.addColorStop(.35, '#777'); f.addColorStop(1, '#0000'); g.fillStyle = f; g.fillRect(X - r, Y - r, r * 2, r * 2);
    }
    return c;
  }
  resize() {
    const b = this.canvas.getBoundingClientRect(); if (!b.width) return;
    this.w = b.width; this.h = b.height; this.dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(b.width * this.dpr); this.canvas.height = Math.round(b.height * this.dpr); this.wake(); this.draw();
  }
  // the country in red; the planet turns to it
  choose(c, turn = true) {
    this.chosen = c; if (turn) { const p = this.world.provs[this.world.countries[c][6]], [lat, lon] = this._latLon(p[2], p[3]); this.goal = [lon, Math.max(-.7, Math.min(.8, lat * .75))]; if (calm.matches) [this.lon, this.lat] = this.goal; }
    this.wake(); this.draw();
  }
  _latLon(x, y) { return [(Math.atan(Math.exp((TOP - y / K) / 1.25)) - Math.PI / 4) / .4, x / K - Math.PI]; }
  countryAt(sx, sy) {
    const { x, y, r } = this.at; const a = (sx - x) / r, b = -(sy - y) / r, m = a * a + b * b; if (m >= 1) return -1;
    const z = Math.sqrt(1 - m), wy = b * Math.cos(this.lat) + z * Math.sin(this.lat), wz = z * Math.cos(this.lat) - b * Math.sin(this.lat);
    const lat = Math.max(-1.45, Math.min(1.45, Math.asin(Math.max(-1, Math.min(1, wy))))), lon = Math.atan2(a, wz) + this.lon;
    const px = Math.floor((((lon + Math.PI) % TAU + TAU) % TAU) * K), py = Math.floor((TOP - 1.25 * Math.log(Math.tan(Math.PI / 4 + .4 * lat))) * K);
    const get = (i, j) => (j < 0 || j >= H ? 0 : this.ids[j * W + ((i % W) + W) % W]);
    for (const [i, j] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) { const p = this.world.provs[get(px + i, py + j)]; if (p) return p[1]; }
    return -1;
  }
  wake() { if (!this.ticking && this.awake) { this.ticking = true; this.was = 0; requestAnimationFrame(t => this._tick(t)); } }
  sleep(on) { this.awake = !on; if (!on) this.wake(); }
  _tick(t) {
    const dt = Math.min(.05, this.was ? (t - this.was) / 1000 : .016); this.was = t; this.ticking = false; if (!this.awake) return;
    if (this.grown < 1) this.grown = Math.min(1, this.grown + dt / 1.3);
    if (!this.held) {
      if (this.goal) {
        let d = this.goal[0] - this.lon; d -= Math.round(d / TAU) * TAU; const e = 1 - Math.exp(-dt * 3.2);
        this.lon += d * e; this.lat += (this.goal[1] - this.lat) * e; if (Math.abs(d) < .002) { this.goal = null; this.rest = 5; this.spin = 0; }
      } else if (!calm.matches) { if (this.rest > 0) this.rest -= dt; else { this.spin += ((this.hover < 0 ? .045 : 0) - this.spin) * Math.min(1, dt * 1.5); this.lon += this.spin * dt; } }
    }
    this.draw(); if (!calm.matches || this.held || this.goal) { this.ticking = true; requestAnimationFrame(n => this._tick(n)); }
  }
  draw() {
    if (!this.w) return; const { gl, u, dpr } = this, p = this.place(this.w, this.h), k = 1 - (1 - this.grown) ** 4;
    this.at = { x: p.x, y: p.y + (1 - k) * p.r * .5, r: p.r * (.82 + .18 * k) }; let { lon, lat } = this, sun = [-.72, .46, .52];
    if (this.fall) {
      const { k: f, to } = this.fall, turn = Math.min(1, f * 1.5), e = turn * turn * (3 - 2 * turn), mix = (a, b, t) => a + (b - a) * t; let d = to.lon - lon; d -= Math.round(d / TAU) * TAU;
      lon += d * e; lat = mix(lat, to.lat, e); this.at = { x: mix(this.at.x, to.x, e), y: mix(this.at.y, to.y, e), r: Math.exp(mix(Math.log(this.at.r), Math.log(to.r), f)) };
      sun = [mix(-.72, -.34, f), mix(.46, .5, f), mix(.52, .8, f)];       // morning comes on the way down
    }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.rect, this.canvas.width, this.canvas.height); gl.uniform2f(u.centre, this.at.x * dpr, this.at.y * dpr); gl.uniform1f(u.radius, this.at.r * dpr);
    gl.uniform3f(u.SUN, ...sun); gl.uniform1f(u.lon0, lon); gl.uniform1f(u.lat0, lat); gl.uniform1f(u.chosen, this.chosen < 0 ? -9 : this.chosen + 1); gl.uniform1f(u.hover, this.hover < 0 ? -9 : this.hover + 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  _hands() {
    const el = this.canvas, at = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }; let last, moved = 0;
    const over = e => { const p = at(e), c = this.countryAt(...p); if (c !== this.hover) { this.hover = c; el.classList.toggle('over', c >= 0); this.draw(); } this.listeners.hover?.(c, ...p); };
    el.addEventListener('pointerdown', e => { if (Math.hypot(at(e)[0] - this.at.x, at(e)[1] - this.at.y) > this.at.r) return; el.setPointerCapture(e.pointerId); last = at(e); moved = 0; this.held = true; this.goal = null; this.wake(); });
    el.addEventListener('pointermove', e => {
      if (!this.held) { if (e.pointerType !== 'touch') over(e); return; }
      const p = at(e), dx = p[0] - last[0], dy = p[1] - last[1]; moved += Math.hypot(dx, dy); last = p;
      this.lon -= dx / this.at.r; this.lat = Math.max(-1, Math.min(1.1, this.lat + dy / this.at.r)); this.spin = Math.max(-1.5, Math.min(1.5, -dx * 40 / this.at.r)); this.rest = 0; if (moved > 5) this.listeners.hover?.(-1);
    });
    const up = e => { if (!this.held) return; this.held = false; if (e.type === 'pointerup' && moved < 6) { const c = this.countryAt(...at(e)); if (c >= 0) this.listeners.pick?.(c); } if (calm.matches) this.draw(); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { this.hover = -1; el.classList.remove('over'); this.listeners.hover?.(-1); });
  }
}
