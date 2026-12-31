// Thirty days with one country: a pocket version of the game's war rules.
export const DAYS = 30;

export class Campaign {
  constructor(world, me, random = Math.random) {
    this.world = world; this.me = me; this.random = random; this.day = 1;
    this.start = world.provs.map(p => (p ? p[1] : -1)); this.owners = this.start.slice();
    this.wars = new Set(); this.beaten = new Set(); this.name = null; this.over = false; this.log = [];
    this.pop = world.countries.map(() => 0); for (const p of world.provs) if (p) this.pop[p[1]] += p[4] || 1;
    this.begun = this.count(me);
  }
  count(c) { let n = 0; for (const o of this.owners) if (o === c) n++; return n; }
  nation(c) { return c === this.me && this.name ? this.name.name : this.world.countries[c][1]; }
  weight(c) { const n = this.world.countries[c]; return Math.sqrt(n[2] / 1e6) + Math.sqrt(n[3] / 1e3); }
  // people and money, shrinking as land is lost, growing by half of what is taken
  force(c) {
    let sum = 0;
    this.owners.forEach((o, i) => { if (o === c) { const p = this.world.provs[i], from = this.start[i]; sum += this.weight(from) * ((p[4] || 1) / this.pop[from]) * (from === c ? 1 : .5); } });
    return c === this.me ? sum / (1 + .12 * Math.max(0, this.wars.size - 1)) : sum;
  }
  touches(i) { const p = this.world.provs[i]; return [...p[6], ...p[7]]; }
  bySea(i) { return !this.world.provs[i][6].some(n => this.owners[n] === this.me); }
  canReach(i) { return !!this.world.provs[i] && this.owners[i] !== this.me && this.touches(i).some(n => this.owners[n] === this.me); }
  odds(i, mine = this.force(this.me), theirs = this.force(this.owners[i])) {
    const raw = mine / (mine + theirs * .8); return Math.min(.95, Math.max(.05, raw * (this.bySea(i) ? .75 : 1)));
  }
  targets() {
    const mine = this.force(this.me), known = new Map(), seen = new Set();
    this.owners.forEach((o, i) => { if (o === this.me) for (const n of this.touches(i)) if (this.owners[n] !== this.me && this.world.provs[n]) seen.add(n); });
    return [...seen].map(i => { const o = this.owners[i]; if (!known.has(o)) known.set(o, this.force(o)); return { i, odds: this.odds(i, mine, known.get(o)) }; });
  }
  // the likeliest gain, leaning towards enemies already fought and towards capitals
  best() {
    const goal = this.forms()[0]?.lands;
    return this.targets().map(t => ({ ...t, v: t.odds + (this.wars.has(this.owners[t.i]) ? .12 : 0) + (this.world.countries[this.start[t.i]][6] === t.i ? .1 : 0) + (goal?.has(t.i) ? .3 : 0) })).sort((a, b) => b.v - a.v)[0];
  }
  attack(i) {
    if (this.over || !this.canReach(i)) return null;
    const foe = this.owners[i], p = this.world.provs[i], chance = this.odds(i), won = this.random() < chance, said = [];
    if (!this.wars.has(foe)) { this.wars.add(foe); said.push(`War with ${this.nation(foe)}.`); }
    const place = p[5] || p[0];
    if (won) { this.owners[i] = this.me; said.push(`${place} taken.`); } else said.push(`The attack on ${place} fails.`);
    if (won) this._fall(foe, said);
    const lost = this._answer(said);
    this.day++; if (this.day > DAYS || this.count(this.me) === 0) { this.over = true; this.day = Math.min(this.day, DAYS); }
    this.log.unshift({ day: this.day, said }); return { won, foe, i, lost, said };
  }
  // hold the capital and most of the people, and the rest gives in
  _fall(foe, said) {
    const cap = this.world.countries[foe][6]; if (this.owners[cap] !== this.me) { if (this.count(foe) === 0) this.wars.delete(foe); return; }
    let held = 0; this.start.forEach((o, i) => { if (o === foe && this.owners[i] === this.me) held += this.world.provs[i][4] || 1; });
    if (held < this.pop[foe] * .5) return;
    this.owners.forEach((o, i) => { if (o === foe) this.owners[i] = this.me; });
    this.wars.delete(foe); this.beaten.add(foe); said.push(`${this.world.countries[foe][1]} surrenders.`);
  }
  _answer(said) {
    const mine = this.force(this.me), lost = [];
    for (const foe of this.wars) {
      const theirs = this.force(foe); if (!theirs || this.random() > .5 * theirs / (theirs + mine)) continue;
      const open = []; this.owners.forEach((o, i) => { if (o === this.me && this.world.provs[i][6].some(n => this.owners[n] === foe)) open.push(i); });
      if (!open.length) continue;
      const own = open.filter(i => this.start[i] === foe), pool = own.length ? own : open, i = pool[Math.floor(this.random() * pool.length)];
      this.owners[i] = foe; lost.push(i); said.push(`${this.nation(foe)} takes ${this.world.provs[i][5] || this.world.provs[i][0]}.`);
    }
    return lost;
  }
  // the unions this country may proclaim, and how much of their land is held
  forms() {
    const code = this.world.countries[this.me][0];
    return this.world.forms.filter(f => f.members.includes(code) && f !== this.name).map(f => {
      const set = new Set(f.members.map(c => this.world.countries.findIndex(n => n[0] === c))), lands = new Set(); let held = 0;
      this.start.forEach((o, i) => { if (set.has(o)) { lands.add(i); if (this.owners[i] === this.me) held++; } });
      return { form: f, lands, held, need: lands.size };
    }).sort((a, b) => (b.form === this.goal) - (a.form === this.goal) || b.held / b.need - a.held / a.need);
  }
  proclaim(f) { const u = this.forms().find(x => x.form === f); if (!u || u.held < u.need) return false; this.name = f; return true; }
}
