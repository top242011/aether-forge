// How each VfxKind and burst is drawn from its pooled state.
import { Vector3 } from 'three';
import type { VfxKind } from '../config/contracts';
import type { ElementId } from '../config/elements';
import { circleCell } from './atlas';
import { type Draw, SHAPE } from './draw';
import { PALETTE, type Palette } from './palette';
import { bolt, copy, core, hash, mote, nearer, plane, ribbonRing, spread, TAU, tmp, UP } from './shapes';

export type BurstKind = 'impact' | 'shatter' | 'nova';
export type Ground = (x: number, z: number) => number;

export const BURST_LIFE: Record<BurstKind, number> = { impact: 0.9, shatter: 1.1, nova: 0.9 };
export const TRAIL_POINTS = 10;

/** Pooled state of one effect. `scale` is the beam length, the burst radius or a size multiplier. */
export interface Look {
  element: ElementId;
  position: Vector3;
  direction: Vector3;
  scale: number;
  charge: number;
  age: number;
  life: number;
  /** 1 while alive, falls to 0 while releasing. */
  fade: number;
  seed: number;
  /** Recent positions, newest first. */
  trail: Vector3[];
  trailLength: number;
}

const LAYER_SPIN = [0.55, -0.9, 1.7];
const BOW_TIPS = [-1, 1];

export const easeOut = (k: number) => 1 - (1 - Math.min(1, Math.max(0, k))) ** 3;

export function circle(d: Draw, element: ElementId, at: Vector3, radius: number, normal: Vector3, t: number, fade = 1) {
  const c = PALETTE[element];
  const p = copy(at);
  const n = copy(normal).normalize();
  for (let layer = 0; layer < 3; layer++) {
    const spin = LAYER_SPIN[layer] * t;
    const q = copy(p).addScaledVector(n, layer * 0.025);
    d.circle(circleCell(element, layer), q, radius, n, spin, c.hot, c.circle, c.edge, fade);
  }
}

/** A ring that follows the terrain, so shock waves are never cut off by a slope. */
export function groundRing(d: Draw, ground: Ground, centre: Vector3, radius: number, width: number, c: Palette, fade = 1) {
  if (width <= 0.01) return;
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * TAU;
    const x = centre.x + Math.cos(a) * radius;
    const z = centre.z + Math.sin(a) * radius;
    d.point(tmp(x, ground(x, z) + 0.16 + width * 0.4, z), width);
  }
  d.stroke(c.core, c.primary, c.edge, 0.3, fade);
}

/** A cel-shaded toon smoke puff. */
export function puff(d: Draw, element: ElementId, at: Vector3, size: number, fade: number) {
  const c = PALETTE[element];
  d.solid('puff', at, size, size * 0.85, UP, 0, c.core, c.circle, c.primary, fade);
}

function arrow(d: Draw, element: ElementId, tip: Vector3, direction: Vector3, length: number, width: number, t: number, seed: number, fade: number) {
  const c = PALETTE[element];
  const head = copy(tip);
  const dir = copy(direction).normalize();
  const tail = copy(head).addScaledVector(dir, -length);
  d.point(tail, width);
  d.point(head, width);
  d.stroke(c.hot, c.primary, c.edge, 0.3, fade);
  d.solid('shard', head, width * 3.4, width * 8, dir, t * 3, c.core, c.primary, c.edge, fade);
  const [u, v] = plane(dir);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + t * 4;
    const side = copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
    const lean = copy(side).addScaledVector(dir, -1.4).normalize();
    const q = copy(tail).addScaledVector(side, width * 1.8);
    d.solid('shard', q, width * 1.5, width * 6, lean, seed, c.core, c.circle, c.edge, fade);
  }
}

function trail(d: Draw, fx: Look, t: number, width: number) {
  const n = fx.trailLength;
  if (n < 2) return;
  const c = PALETTE[fx.element];
  const strands = fx.element === 'water' || fx.element === 'wind' || fx.element === 'gravity' ? 2 : 1;
  const [u, v] = plane(fx.direction);
  for (let s = 0; s < strands; s++) {
    for (let i = 0; i < n; i++) {
      const k = i / n;
      const p = copy(fx.trail[i]);
      if (fx.element === 'lightning' && i > 0) {
        const strike = Math.floor(t * 14) * 3.1 + i + fx.seed;
        p.addScaledVector(u, (hash(strike) - 0.5) * width * 3.5).addScaledVector(v, (hash(strike * 1.7) - 0.5) * width * 3.5);
      } else if (strands > 1) {
        const a = k * 4.5 - t * 14 + s * Math.PI;
        p.addScaledVector(u, Math.cos(a) * width * 1.2 * k).addScaledVector(v, Math.sin(a) * width * 1.2 * k);
      }
      d.point(p, width * (1 - k));
    }
    if (fx.element === 'gravity') d.stroke(c.circle, c.primary, c.edge, 0.15, fx.fade);
    else d.stroke(c.hot, c.primary, c.edge, 0.22, fx.fade);
  }
  for (let i = 2; i < n; i += 2) {
    const jitter = spread(i, fx.seed, -1).multiplyScalar(width * 1.2);
    mote(d, fx.element, jitter.add(fx.trail[i]), width * 2 * (1 - i / n), fx.direction, t, fx.seed + i, fx.fade);
    if (fx.element === 'earth') puff(d, fx.element, fx.trail[i], width * (1 + i / n), fx.fade * 0.7);
  }
}

function beam(d: Draw, fx: Look, t: number) {
  const { element, fade } = fx;
  const c = PALETTE[element];
  const dir = copy(fx.direction).normalize();
  const length = fx.scale * easeOut(fx.age / 0.12);
  const [u, v] = plane(dir);
  const width = 0.62 * fade * (1 + 0.08 * Math.sin(t * 40));
  const along = (s: number) => copy(fx.position).addScaledVector(dir, s);

  // Shell and white-hot core are one ribbon, banded across its width.
  for (let i = 0; i <= 28; i++) {
    const s = (i / 28) * length;
    const p = along(s);
    const wobble = element === 'lightning' ? (hash(Math.floor(t * 14) + i) - 0.5) * 0.45
      : element === 'water' ? Math.sin(s * 2.2 - t * 22) * 0.1 : 0;
    d.point(p.addScaledVector(u, wobble), width * Math.min(1, 0.25 + s * 0.5) * (1 + Math.min(s, 30) * 0.04 + 0.12 * Math.sin(s * 3 - t * 26)));
  }
  d.stroke(c.hot, c.primary, c.edge, 0.26, 1);

  // Spiral ribbons.
  const points = 64;
  for (let strand = 0; strand < 2; strand++) {
    for (let i = 0; i <= points; i++) {
      const s = (i / points) * length;
      const a = s * 1.9 - t * 15 + strand * Math.PI;
      const r = 0.52 * Math.min(1, 0.3 + s * 0.4);
      d.point(along(s).addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r), 0.13 * fade);
    }
    d.stroke(c.core, c.circle, c.edge, 0.3, 1);
  }

  for (let i = 0; i < 9; i++) {
    const s = ((t * 1.5 + i / 9) % 1) * length;
    const a = i * 2.4 + s;
    const p = along(s).addScaledVector(u, Math.cos(a) * 0.55).addScaledVector(v, Math.sin(a) * 0.55);
    mote(d, element, p, 0.42 * fade, dir, t, fx.seed + i, fade);
  }
  circle(d, element, along(0.15), 0.6 * fade, dir, t * 2.5, fade);
  core(d, element, along(0.3), 0.55 * fade, dir, t, fx.seed, fade);
  core(d, element, along(length), 1.1 * fade, dir, t, fx.seed + 1, fade);
}

function bow(d: Draw, fx: Look, t: number) {
  const { element, charge, fade } = fx;
  const c = PALETTE[element];
  const size = 1.15 * fx.scale * easeOut(fx.age / 0.18);
  const dir = copy(fx.direction).normalize();
  const right = tmp().crossVectors(dir, UP).normalize();
  const up = tmp().crossVectors(right, dir).normalize();
  // Canted like an anime archer's bow, so the string shows from behind.
  const axis = up.multiplyScalar(Math.cos(0.62)).addScaledVector(right, Math.sin(0.62));
  const limb = (k: number) => copy(fx.position)
    .addScaledVector(axis, k * size)
    .addScaledVector(dir, size * (-(0.3 + 0.22 * charge) * k * k + 0.16 * k ** 8));
  for (let i = -12; i <= 12; i++) {
    const k = i / 12;
    d.point(limb(k), size * (0.2 - 0.12 * Math.abs(k)));
  }
  d.stroke(c.core, c.primary, c.edge, 0.3, fade);

  const nock = copy(fx.position).addScaledVector(dir, -size * (0.3 + 0.85 * charge));
  d.point(limb(-1), size * 0.05);
  d.point(nock, size * 0.05);
  d.point(limb(1), size * 0.05);
  d.stroke(c.hot, c.core, c.edge, 0.4, fade);

  for (const k of BOW_TIPS) core(d, element, limb(k), size * 0.26, axis, t, fx.seed + k, fade);
  const tip = copy(nock).addScaledVector(dir, size * 1.55);
  arrow(d, element, tip, dir, size * 1.55, 0.085 * fx.scale, t, fx.seed, fade);
  core(d, element, tip, size * (0.18 + 0.42 * charge), dir, t, fx.seed, fade);
  // Power gathering into the nock.
  for (let i = 0; i < Math.round(charge * 9); i++) {
    const k = (t * 1.7 + i / 9) % 1;
    const from = spread(i, fx.seed, -1).multiplyScalar(size * (1 - k) * 1.1).add(nock);
    mote(d, element, from, size * 0.22 * (0.4 + k), copy(nock).sub(from), t, fx.seed + i, fade);
  }
}

function mine(d: Draw, fx: Look, t: number, ground: Ground) {
  const { x, z } = fx.position;
  const size = fx.scale * easeOut(fx.age / 0.3) * fx.fade;
  const normal = tmp(ground(x - 0.4, z) - ground(x + 0.4, z), 0.8, ground(x, z - 0.4) - ground(x, z + 0.4)).normalize();
  const floor = tmp(x, ground(x, z), z);
  // Hover at grass-tip height, or the rune would be hidden in the meadow.
  circle(d, fx.element, copy(floor).addScaledVector(normal, 0.55), 1.15 * size, normal, t, fx.fade);
  const hover = copy(floor).addScaledVector(UP, 1.25 + Math.sin(t * 3 + fx.seed) * 0.1);
  core(d, fx.element, hover, 0.7 * size, UP, t, fx.seed, fx.fade);
  const k = (t * 0.9 + fx.seed) % 1;
  groundRing(d, ground, floor, size * (0.3 + 1.1 * k), 0.14 * (1 - k), PALETTE[fx.element], fx.fade);
}

export const KINDS: Record<VfxKind, (d: Draw, fx: Look, t: number, ground: Ground) => void> = {
  circle(d, fx, t) {
    const radius = 1.3 * fx.scale * easeOut(fx.age / 0.25) * (1 + 0.18 * fx.charge) * (0.6 + 0.4 * fx.fade);
    circle(d, fx.element, fx.position, radius, fx.direction, t * (1 + fx.charge), fx.fade);
    const [u, v] = plane(copy(fx.direction).normalize());
    for (let i = 0; i < 5; i++) {
      const a = t * 1.8 + (i / 5) * TAU;
      const p = copy(fx.position).addScaledVector(u, Math.cos(a) * radius * 1.14).addScaledVector(v, Math.sin(a) * radius * 1.14);
      const tangent = copy(v).multiplyScalar(Math.cos(a)).addScaledVector(u, -Math.sin(a));
      mote(d, fx.element, p, 0.34 * fx.scale, tangent, t, fx.seed + i, fx.fade);
    }
  },
  beam,
  bow,
  mine,
  barrier(d, fx, t) {
    const c = PALETTE[fx.element];
    const radius = 1.9 * fx.scale * (0.6 + 0.4 * easeOut(fx.age / 0.2));
    d.barrier(fx.position, radius, fx.direction, c.hot, c.circle, c.edge, fx.fade, t * 0.8 + fx.seed);
    const n = copy(fx.direction).normalize();
    const [u, v] = plane(n);
    // Element motes skating around the rim.
    for (let i = 0; i < 6; i++) {
      const a = t * 1.3 + (i / 6) * TAU;
      const p = copy(fx.position).addScaledVector(u, Math.cos(a) * radius * 0.8)
        .addScaledVector(v, Math.sin(a) * radius * 0.62).addScaledVector(n, -radius * 0.2);
      mote(d, fx.element, p, 0.36 * fx.scale, copy(v).multiplyScalar(Math.cos(a)).addScaledVector(u, -Math.sin(a)), t, fx.seed + i, fx.fade);
    }
  },
  arrow(d, fx, t) {
    arrow(d, fx.element, fx.position, fx.direction, 1.5 * fx.scale, 0.1 * fx.scale * fx.fade, t, fx.seed, fx.fade);
    core(d, fx.element, fx.position, 0.45 * fx.scale * fx.fade, fx.direction, t, fx.seed, fx.fade);
    trail(d, fx, t, 0.3 * fx.scale);
  },
  orb(d, fx, t) {
    core(d, fx.element, fx.position, 1.15 * fx.scale * easeOut(fx.age / 0.2) * fx.fade, fx.direction, t, fx.seed, fx.fade);
    trail(d, fx, t, 0.45 * fx.scale);
  },
  lance(d, fx, t) {
    const s = fx.scale * fx.fade;
    const dir = copy(fx.direction).normalize();
    arrow(d, fx.element, fx.position, dir, 2.8 * fx.scale, 0.19 * s, t, fx.seed, fx.fade);
    const guard = copy(fx.position).addScaledVector(dir, -0.8 * fx.scale);
    ribbonRing(d, guard, dir, 0.42 * s, 0.14 * s, PALETTE[fx.element], fx.fade);
    core(d, fx.element, guard, 0.5 * s, dir, t, fx.seed, fx.fade);
    trail(d, fx, t, 0.42 * fx.scale);
  },
  rain_drop(d, fx, t) {
    const c = PALETTE[fx.element];
    const s = fx.scale * fx.fade;
    const back = copy(fx.direction).normalize().negate();
    d.streak(SHAPE.drop, copy(fx.position).addScaledVector(back, 0.45 * s), 0.2 * s, 0.75 * s, back, c.core, c.primary, c.edge, fx.fade, fx.seed);
    core(d, fx.element, fx.position, 0.38 * s, fx.direction, t, fx.seed, fx.fade);
    trail(d, fx, t, 0.16 * fx.scale);
  },
};

function flash(d: Draw, element: ElementId, at: Vector3, size: number, k: number) {
  if (k >= 1) return;
  const c = PALETTE[element];
  const s = size * (0.4 + 0.6 * easeOut(k * 2)) * (1 - k * k);
  d.sprite(SHAPE.star, nearer(d, at, 0.5), s, s, c.hot, c.primary, c.edge, 0.3);
}

export function burst(d: Draw, kind: BurstKind, fx: Look, t: number, ground: Ground) {
  const { element } = fx;
  const c = PALETTE[element];
  const radius = fx.scale;
  const k = fx.age / fx.life;
  const out = easeOut(k);
  const fade = Math.min(1, (1 - k) * 2.2);
  const centre = copy(fx.position);
  centre.y = Math.max(centre.y, ground(centre.x, centre.z) + 0.4);
  const above = (p: Vector3, clearance: number) => {
    p.y = Math.max(p.y, ground(p.x, p.z) + clearance);
    return p;
  };

  flash(d, element, centre, radius * 0.85, k / 0.3);
  groundRing(d, ground, centre, radius * (0.25 + out), 0.34 * (1 - k), c);

  if (kind === 'impact') {
    for (let i = 0; i < 16; i++) {
      const dir = spread(i, fx.seed);
      const reach = radius * (0.35 + 0.75 * hash(fx.seed + i)) * out;
      const size = (0.35 + radius * 0.2) * (1 - 0.6 * k);
      const p = copy(centre).addScaledVector(dir, reach);
      const velocity = copy(dir);
      if (element === 'fire') p.y += k * radius * 0.8;
      else if (element === 'earth' || element === 'water') {
        p.y += radius * (1.2 * k - 2 * k * k);
        velocity.y += 1.2 - 4 * k;
      } else if (element === 'wind') {
        const a = i * 2.4 + k * 5;
        p.set(centre.x + Math.cos(a) * reach, centre.y + dir.y * reach * 0.7 + k, centre.z + Math.sin(a) * reach);
      } else if (element === 'gravity') {
        const a = i * 2.4 + k * 7;
        const pull = radius * 1.3 * (1 - out);
        p.set(centre.x + Math.cos(a) * pull, centre.y + dir.y * pull + 0.3, centre.z + Math.sin(a) * pull);
        velocity.subVectors(centre, p);
      }
      if (element === 'lightning') {
        if (i < 8) bolt(d, centre, above(p, 0.1), 0.24 * fade, c, t, fx.seed + i * 5);
      } else mote(d, element, above(p, size * 0.3), size, velocity, t, fx.seed + i, fade);
    }
    if (element === 'gravity') core(d, element, centre, radius * 0.75 * Math.sin(Math.PI * Math.min(1, k)), UP, t, fx.seed);
  } else if (kind === 'shatter') {
    // Something erupts out of the ground all around.
    const rise = Math.min(1, k * 6) * fade;
    for (let i = 0; i < 18; i++) {
      const a = i * 2.39996 + fx.seed;
      const r = radius * (0.25 + 0.75 * Math.sqrt((i + 0.5) / 18)) * (0.55 + 0.45 * out);
      const x = centre.x + Math.cos(a) * r;
      const z = centre.z + Math.sin(a) * r;
      const height = radius * (0.5 + 0.5 * hash(fx.seed + i)) * rise;
      const foot = tmp(x, ground(x, z), z);
      const lean = tmp(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35);
      const mid = copy(foot).addScaledVector(UP, height * 0.45);
      if (height < 0.05) continue;
      if (element === 'ice') d.solid('shard', mid, height * 0.42, height * 1.3, lean, a, c.core, c.primary, c.edge);
      else if (element === 'earth') d.solid('rock', mid, height * 0.5, height, lean, a, c.circle, c.primary, c.edge);
      else if (element === 'lightning') bolt(d, mid.addScaledVector(UP, height), foot, 0.2, c, t, fx.seed + i * 3, fade);
      else if (element === 'gravity') {
        mote(d, element, copy(foot).addScaledVector(UP, height * (0.4 + k)).lerp(centre, out * 0.5), height * 0.7, lean, t, i, fade);
      } else if (element === 'fire') {
        d.streak(SHAPE.flame, mid, height * 0.3, height * 0.6, UP, c.core, c.primary, c.edge, fade, i);
      } else mote(d, element, mid.addScaledVector(UP, height * k), height * 0.55, copy(lean).negate(), t, i, fade);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + fx.seed;
      const x = centre.x + Math.cos(a) * radius * (0.4 + 0.75 * out);
      const z = centre.z + Math.sin(a) * radius * (0.4 + 0.75 * out);
      puff(d, element, tmp(x, ground(x, z) + 0.2 + k * 0.5, z), radius * 0.28 * (0.4 + out), fade);
    }
    return;
  } else {
    for (let i = 0; i < 3; i++) {
      const height = (i - 0.6) * radius * 0.28;
      const r = radius * out * (i === 1 ? 1 : 0.8);
      ribbonRing(d, above(copy(centre).add(tmp(0, height, 0)), 0.2), UP, r, 0.45 * (1 - k), c);
    }
    for (let i = 0; i < 26; i++) {
      const dir = spread(i, fx.seed, -0.2);
      const p = above(copy(dir).multiplyScalar(radius * out).add(centre), 0.25);
      if (element === 'lightning') {
        if (i < 10) bolt(d, centre, p, 0.22 * fade, c, t, fx.seed + i * 5);
      } else {
        const velocity = element === 'gravity' ? copy(dir).negate() : element === 'wind' ? tmp(-dir.z, 0, dir.x) : dir;
        mote(d, element, p, (0.35 + radius * 0.12) * (1 - 0.4 * k), velocity, t, fx.seed + i, fade);
      }
    }
    core(d, element, centre, radius * 0.45 * (1 - k), UP, t, fx.seed);
  }
  if (kind !== 'nova') {
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + fx.seed;
      const p = tmp(centre.x + Math.cos(a) * radius * 0.55 * out, centre.y - 0.2 + k * radius * 0.45 * hash(i), centre.z + Math.sin(a) * radius * 0.55 * out);
      puff(d, element, above(p, 0.2), radius * (0.2 + 0.15 * hash(i + fx.seed)) * (0.5 + out), fade * 0.9);
    }
  }
}
