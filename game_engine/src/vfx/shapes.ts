// The element vocabulary. Each element has its own shape and motion, so it reads without colour:
// fire = flames, lightning = jagged bolts, ice = shards, water = drops and rings, wind = crescents,
// earth = rock chunks, gravity = dark sphere with an accretion ring.
import { Vector3 } from 'three';
import type { ElementId } from '../config/elements';
import { type Draw, SHAPE } from './draw';
import { PALETTE, type Palette } from './palette';

export const TAU = Math.PI * 2;
export const UP = new Vector3(0, 1, 0);

/** Scratch vectors, reused in turn. One effect takes far fewer than the ring holds. */
const scratch = Array.from({ length: 4096 }, () => new Vector3());
let next = 0;
export const tmp = (x = 0, y = 0, z = 0) => scratch[(next = (next + 1) % scratch.length)].set(x, y, z);
export const copy = (v: Vector3) => scratch[(next = (next + 1) % scratch.length)].copy(v);

/** Deterministic 0..1 noise, so effects need no per-particle state. */
export function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
}

/** A unit vector spread over the upper hemisphere (lift > 0) or the whole sphere (lift = -1). */
export function spread(i: number, seed: number, lift = 0.15): Vector3 {
  const y = lift + hash(seed + i * 3.1) * (1 - lift);
  const a = i * 2.39996 + seed;
  const flat = Math.sqrt(Math.max(0, 1 - y * y));
  return tmp(Math.cos(a) * flat, y, Math.sin(a) * flat);
}

/** Moves a point towards the camera, to layer flat shapes without z-fighting. */
export function nearer(d: Draw, p: Vector3, by: number): Vector3 {
  const v = copy(d.camera).sub(p).normalize();
  return v.multiplyScalar(by).add(p);
}

const span: [Vector3, Vector3] = [new Vector3(), new Vector3()];

/** Two unit vectors spanning the plane with this normal. Destructure the result at once. */
export function plane(normal: Vector3): [Vector3, Vector3] {
  const u = tmp().crossVectors(normal, Math.abs(normal.y) > 0.9 ? tmp(1, 0, 0) : UP).normalize();
  const v = tmp().crossVectors(normal, u).normalize();
  span[0] = u;
  span[1] = v;
  return span;
}

export function ribbonRing(
  d: Draw, centre: Vector3, normal: Vector3, radius: number, width: number, pal: Palette, fade = 1,
  start = 0, arc = TAU,
) {
  const [u, v] = plane(normal);
  for (let i = 0; i <= 32; i++) {
    const a = start + (i / 32) * arc;
    const p = copy(centre).addScaledVector(u, Math.cos(a) * radius).addScaledVector(v, Math.sin(a) * radius);
    d.point(p, width * (arc < TAU ? Math.sin((Math.PI * (i + 0.5)) / 33) : 1));
  }
  d.stroke(pal.core, pal.primary, pal.edge, 0.3, fade);
}

/** A jagged bolt that takes a new shape 14 times a second. */
export function bolt(d: Draw, a: Vector3, b: Vector3, width: number, pal: Palette, t: number, seed: number, fade = 1) {
  const from = copy(a);
  const to = copy(b);
  const length = from.distanceTo(to);
  const [u, v] = plane(copy(to).sub(from).normalize());
  const strike = Math.floor(t * 14) * 7.31 + seed;
  const steps = 9;
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    const jag = i === 0 || i === steps ? 0 : length * 0.17;
    const p = copy(from).lerp(to, k)
      .addScaledVector(u, (hash(strike + i) - 0.5) * jag * 2 * (i % 2 ? 1 : 0.4))
      .addScaledVector(v, (hash(strike + i * 9.7) - 0.5) * jag * 2);
    d.point(p, width * (1 - 0.6 * k));
  }
  d.stroke(pal.hot, pal.primary, pal.edge, 0.22, fade);
}

/** One particle of an element, moving along `dir`. */
export function mote(
  d: Draw, element: ElementId, at: Vector3, size: number, dir: Vector3, t: number, seed: number, fade = 1,
) {
  const c = PALETTE[element];
  const p = copy(at);
  if (size <= 0.01) return;
  switch (element) {
    case 'fire': {
      const axis = tmp(-dir.x * 0.4, 1, -dir.z * 0.4);
      d.streak(SHAPE.flame, p, size * 0.55, size * 0.85, axis, c.core, c.primary, c.edge, fade, seed);
      break;
    }
    case 'water':
      d.streak(SHAPE.drop, p, size * 0.5, size * 0.68, copy(dir).negate(), c.core, c.primary, c.edge, fade, seed);
      break;
    case 'wind':
      d.sprite(SHAPE.crescent, p, size * 0.75, size * 0.75, c.core, c.primary, c.edge, t * 11 + seed * 6, fade);
      break;
    case 'ice':
      d.solid('shard', p, size * 0.38, size * 1.15, dir, seed * 6, c.core, c.primary, c.edge, fade);
      break;
    case 'earth':
      d.solid('rock', p, size * 0.6, size * 0.55, spread(seed * 17, 3, -1), t * 4 + seed, c.circle, c.primary, c.edge, fade);
      break;
    case 'lightning': {
      const half = copy(dir).normalize().multiplyScalar(size * 0.75);
      bolt(d, copy(p).sub(half), copy(p).add(half), size * 0.3, c, t, seed * 31, fade);
      break;
    }
    case 'gravity':
      d.solid('puff', p, size * 0.5, size * 0.5, UP, 0, c.primary, c.edge, c.edge, fade);
      d.decal(SHAPE.ring, p, size * 0.5, tmp(0.3, 1, 0.2).normalize(), c.circle, c.primary, c.edge, 0, fade);
      break;
  }
}

/** The body of an element: an orb of this diameter. */
export function core(
  d: Draw, element: ElementId, at: Vector3, size: number, axis: Vector3, t: number, seed: number, fade = 1,
) {
  const c = PALETTE[element];
  const p = copy(at);
  const along = copy(axis).normalize();
  if (size <= 0.01) return;
  switch (element) {
    case 'fire':
      d.solid('puff', p, size * 0.55, size * 0.55, UP, 0, c.hot, c.hot, c.primary, fade);
      d.streak(SHAPE.flame, nearer(d, p, -size * 0.2).addScaledVector(UP, size * 0.24), size * 0.55, size * 0.8, UP,
        c.core, c.primary, c.edge, fade, seed);
      for (let i = 0; i < 5; i++) {
        const k = (t * 1.8 + i / 5) % 1;
        const a = i * 2.4 + t * 2;
        const q = copy(p).add(tmp(Math.cos(a) * size * 0.4, (k - 0.25) * size, Math.sin(a) * size * 0.4));
        mote(d, element, q, size * 0.55 * (1 - k), UP, t, seed + i, fade);
      }
      break;
    case 'lightning':
      d.solid('puff', p, size * 0.42, size * 0.42, UP, 0, c.hot, c.hot, c.primary, fade);
      for (let i = 0; i < 6; i++) {
        const reach = spread(i + Math.floor(t * 9) * 6, seed, -1).multiplyScalar(size * 0.85);
        bolt(d, p, reach.add(p), size * 0.15, c, t, seed + i * 13, fade);
      }
      break;
    case 'ice':
      d.solid('shard', p, size * 0.5, size * 1.35, along, t * 2, c.core, c.primary, c.edge, fade);
      for (let i = 0; i < 6; i++) {
        const out = spread(i, seed, -1);
        const q = copy(out).multiplyScalar(size * 0.34).add(p);
        d.solid('shard', q, size * 0.22, size * 0.75, out, t * 2, c.core, c.primary, c.edge, fade);
      }
      break;
    case 'water':
      d.solid('puff', p, size * 0.68, size * 0.68, UP, 0, c.core, c.primary, c.edge, fade);
      for (let i = 0; i < 2; i++) {
        const tilt = tmp(Math.sin(t * 2.3 + i * 3), 1.2, Math.cos(t * 1.9 + i * 2)).normalize();
        ribbonRing(d, p, tilt, size * (0.52 + i * 0.1), size * 0.13, c, fade, t * (5 - i * 9), 4.6);
      }
      break;
    case 'wind':
      d.solid('puff', p, size * 0.3, size * 0.3, UP, 0, c.core, c.core, c.primary, fade);
      for (let i = 0; i < 3; i++) {
        d.sprite(SHAPE.crescent, nearer(d, p, i * 0.02), size * (0.42 + i * 0.14), size * (0.42 + i * 0.14),
          c.core, c.primary, c.edge, t * (13 - i * 3) + i * 2.1, fade);
      }
      break;
    case 'earth':
      d.solid('rock', p, size * 0.78, size * 0.72, tmp(0.4, 1, 0.3), t * 2.2 + seed, c.circle, c.primary, c.edge, fade);
      for (let i = 0; i < 4; i++) {
        const a = t * 3 + (i / 4) * TAU;
        const q = copy(p).add(tmp(Math.cos(a) * size * 0.72, Math.sin(a * 2) * size * 0.14, Math.sin(a) * size * 0.72));
        mote(d, element, q, size * 0.36, along, t, seed + i, fade);
      }
      break;
    case 'gravity': {
      d.solid('puff', p, size * 0.7, size * 0.7, UP, 0, c.primary, c.edge, c.edge, fade);
      const tilt = tmp(0.35, 1, 0.45).normalize();
      ribbonRing(d, p, tilt, size * 0.68, size * 0.2, c, fade);
      const [u, v] = plane(tilt);
      // Matter falling in along spirals.
      for (let arm = 0; arm < 3; arm++) {
        for (let i = 0; i <= 14; i++) {
          const k = i / 14;
          const r = size * (1.15 - 0.75 * k);
          const a = arm * (TAU / 3) + k * 3.4 + t * 5;
          d.point(copy(p).addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r), size * 0.11 * k + 0.01);
        }
        d.stroke(c.circle, c.primary, c.edge, 0.2, fade);
      }
      break;
    }
  }
}
