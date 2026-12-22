// The seven reactions of docs/SPELL_GRAMMAR.md, drawn from `reaction:triggered`.
import type { Vector3 } from 'three';
import type { ReactionId } from '../config/contracts';
import type { ElementId } from '../config/elements';
import { circleCell } from './atlas';
import { type Draw, SHAPE } from './draw';
import { burst, easeOut, type Ground, groundRing, type Look, puff } from './effects';
import { PALETTE } from './palette';
import { bolt, copy, core, hash, mote, nearer, ribbonRing, spread, TAU, tmp, UP } from './shapes';

export const REACTION_LOOK: Record<ReactionId, { element: ElementId; life: number }> = {
  FIRE_TORNADO: { element: 'fire', life: 3 },
  DEEP_FREEZE: { element: 'ice', life: 2.5 },
  ELECTRO_CHAIN: { element: 'lightning', life: 1.1 },
  THERMAL_SHOCK: { element: 'fire', life: 1.2 },
  CRYSTAL_RESONANCE: { element: 'earth', life: 2.4 },
  METEOR_SINGULARITY: { element: 'gravity', life: 2.4 },
  MIST_VEIL: { element: 'water', life: 5 },
};

/** Reused to draw the meteor strike with the burst painters. */
const hit = {} as Look;

type Painter = (d: Draw, fx: Look, t: number, ground: Ground, floor: Vector3) => void;

/** A point on the terrain at this angle and distance from the centre, raised by `lift`. */
function on(ground: Ground, centre: Vector3, angle: number, radius: number, lift: number): Vector3 {
  const x = centre.x + Math.cos(angle) * radius;
  const z = centre.z + Math.sin(angle) * radius;
  return tmp(x, ground(x, z) + lift, z);
}

const fadeOut = (fx: Look, seconds = 0.4) => Math.min(1, (fx.life - fx.age) / seconds);

const PAINTERS: Record<ReactionId, Painter> = {
  FIRE_TORNADO(d, fx, t, ground, floor) {
    const fade = fadeOut(fx);
    const centre = copy(floor).add(tmp(Math.sin(fx.age * 1.1) * 1.6, 0, fx.age * 0.5));
    centre.y = ground(centre.x, centre.z);
    const grow = easeOut(fx.age / 0.4);
    for (let i = 0; i < 54; i++) {
      const k = (i / 54 + fx.age * 0.45) % 1;
      const a = i * 2.4 + t * 8 - k * 4;
      const r = (0.3 + k * 1.7) * grow;
      const p = copy(centre).add(tmp(Math.cos(a) * r, 0.3 + k * 5 * grow, Math.sin(a) * r));
      mote(d, 'fire', p, 0.7 + k * 0.7, tmp(Math.sin(a), 0, -Math.cos(a)), t, i, fade);
    }
    const wind = PALETTE.wind;
    for (let s = 0; s < 3; s++) {
      for (let i = 0; i <= 40; i++) {
        const k = i / 40;
        const a = s * (TAU / 3) + k * 9 - t * 10;
        const r = (0.55 + k * 1.85) * grow;
        d.point(copy(centre).add(tmp(Math.cos(a) * r, 0.2 + k * 5.4 * grow, Math.sin(a) * r)), 0.22 * Math.sin(Math.PI * k) + 0.02);
      }
      d.stroke(wind.core, wind.primary, wind.edge, 0.3, fade);
    }
    groundRing(d, ground, centre, 1.7 * grow, 0.25, PALETTE.fire, fade);
    for (let i = 0; i < 8; i++) puff(d, 'fire', on(ground, centre, t * 4 + (i / 8) * TAU, 1.4, 0.3), 0.7 * grow, fade * 0.8);
  },

  DEEP_FREEZE(d, fx, t, ground, floor) {
    const ice = PALETTE.ice;
    const fade = fadeOut(fx, 0.3);
    const grow = easeOut(fx.age / 0.22) * fade;
    d.circle(circleCell('ice', 1), copy(floor).add(tmp(0, 0.25, 0)), 3 * easeOut(fx.age / 0.4), UP, t * 0.15, ice.core, ice.primary, ice.edge, fade);
    for (let i = 0; i < 22; i++) {
      const inner = i < 7;
      const a = i * 2.39996;
      const r = inner ? 0.75 : 2 + hash(i) * 0.5;
      const height = (inner ? 3 + hash(i + 3) : 1.2 + hash(i + 3)) * grow;
      const lean = tmp(Math.cos(a) * (inner ? 0.22 : 0.55), 1, Math.sin(a) * (inner ? 0.22 : 0.55));
      d.solid('shard', on(ground, floor, a, r, height * 0.4), height * 0.36, height * 1.25, lean, a, ice.core, ice.primary, ice.edge);
    }
    groundRing(d, ground, floor, 3.1 * easeOut(fx.age / 0.5), 0.26, PALETTE.water, fade);
    for (let i = 0; i < 14; i++) {
      const k = (fx.age * 0.5 + i / 14) % 1;
      const p = on(ground, floor, i * 2.4 + t * 0.4, 1 + 2 * hash(i), 0.3 + k * 2.4);
      d.sprite(SHAPE.star, p, 0.2, 0.2, ice.core, ice.primary, ice.edge, t + i, fade);
    }
  },

  ELECTRO_CHAIN(d, fx, t, ground, floor) {
    const c = PALETTE.lightning;
    const fade = fadeOut(fx, 0.3);
    const centre = copy(floor).add(tmp(0, 1.8, 0));
    core(d, 'lightning', centre, 2.1, UP, t, fx.seed, fade);
    for (let i = 0; i < 4; i++) {
      // Arcs leap out one after another.
      if (fx.age < i * 0.08) continue;
      const a = (i / 4) * TAU + fx.seed + 0.4;
      const foot = on(ground, floor, a, 3.6 + hash(fx.seed + i), 0);
      const target = copy(foot).add(tmp(0, 1.2, 0));
      bolt(d, centre, target, 0.6, c, t, fx.seed + i * 11, fade);
      bolt(d, centre, target, 0.16, c, t + 0.035, fx.seed + i * 29, fade);
      core(d, 'lightning', target, 1, UP, t, i, fade);
      // Water carries the charge: a splash and a ripple under every target.
      ribbonRing(d, copy(foot).add(tmp(0, 0.2, 0)), UP, 0.4 + ((fx.age * 2 + i * 0.3) % 1), 0.17, PALETTE.water, fade);
      for (let j = 0; j < 5; j++) {
        const dir = spread(j, i + fx.seed, 0.5);
        mote(d, 'water', copy(dir).multiplyScalar(0.5 + fx.age).add(foot), 0.4, dir, t, j, fade);
      }
    }
  },

  THERMAL_SHOCK(d, fx, t, ground, floor) {
    const fire = PALETTE.fire;
    const ice = PALETTE.ice;
    const k = fx.age / fx.life;
    const out = easeOut(k);
    const fade = fadeOut(fx, 0.45);
    const centre = copy(floor).add(tmp(0, 1.2, 0));
    if (k < 0.35) {
      const size = 3.4 * easeOut(k * 6) * (1 - k * 2);
      d.sprite(SHAPE.star, nearer(d, centre, 1), size, size, fire.hot, fire.primary, fire.edge, 0);
      d.sprite(SHAPE.star, nearer(d, centre, 0.5), size * 0.85, size * 0.85, ice.core, ice.primary, ice.edge, Math.PI / 4);
    }
    // Fire on one side of every pair, ice on the other.
    for (let i = 0; i < 34; i++) {
      const dir = spread(i, fx.seed, -0.1);
      const p = copy(dir).multiplyScalar(4 * out * (0.55 + 0.45 * hash(i))).add(centre);
      p.y = Math.max(p.y, ground(p.x, p.z) + 0.3);
      const frozen = (p.x - centre.x) > 0;
      mote(d, frozen ? 'ice' : 'fire', p, (frozen ? 1.7 : 1.1) * (1 - 0.5 * k), dir, t, i, fade);
    }
    groundRing(d, ground, floor, 0.5 + 4.2 * out, 0.4 * (1 - k), fire);
    groundRing(d, ground, floor, 0.2 + 3.1 * out, 0.34 * (1 - k), ice);
    for (let i = 0; i < 9; i++) {
      const p = on(ground, floor, i * 2.4, 1.6 * out, 0.6 + k * (1.5 + hash(i)));
      puff(d, 'ice', p, 1 * (0.3 + out) * (0.6 + 0.4 * hash(i)), fade);
    }
  },

  CRYSTAL_RESONANCE(d, fx, t, ground, floor) {
    const earth = PALETTE.earth;
    const bolts = PALETTE.lightning;
    const fade = fadeOut(fx, 0.3);
    // Three pulses, 0.7 s apart.
    const pulse = ((fx.age - 0.25) % 0.7) / 0.7;
    const beating = fx.age >= 0.25 && fx.age < 2.35;
    const swell = easeOut(fx.age / 0.5) * fade * (1 + (beating ? 0.16 * (1 - pulse) ** 3 : 0));
    for (let i = 0; i < 11; i++) {
      const a = i * 2.39996;
      const r = i === 0 ? 0 : 0.5 + 1.3 * hash(i);
      const height = (i === 0 ? 4.2 : 1.4 + 1.8 * hash(i + 5)) * swell;
      const c = i % 3 === 1 ? bolts : earth;
      const lean = tmp(Math.cos(a) * r * 0.4, 1, Math.sin(a) * r * 0.4);
      d.solid('shard', on(ground, floor, a, r, height * 0.42), height * 0.38, height * 1.15, lean, a, c.core, c.primary, c.edge);
    }
    for (let i = 0; i < 9; i++) mote(d, 'earth', on(ground, floor, i * 2.4, 2.1, 0.15), 0.55 * fade, UP, 0, i);
    if (!beating) return;
    groundRing(d, ground, floor, 0.6 + 3.6 * easeOut(pulse), 0.45 * (1 - pulse), earth);
    ribbonRing(d, copy(floor).add(tmp(0, 1.5, 0)), UP, 0.3 + 2.6 * easeOut(pulse), 0.24 * (1 - pulse), bolts);
    for (let i = 0; i < 4; i++) {
      bolt(d, copy(floor).add(tmp(0, 3.8 * swell, 0)), on(ground, floor, i * 1.7 + t, 1.9, 0.4), 0.14 * (1 - pulse), bolts, t, i * 7);
    }
  },

  METEOR_SINGULARITY(d, fx, t, ground, floor) {
    const centre = copy(floor).add(tmp(0, 1.6, 0));
    const pulling = fx.age / 1.15;
    if (pulling < 1) {
      core(d, 'gravity', centre, 2.1 * easeOut(pulling * 3), UP, t, fx.seed);
      for (let i = 0; i < 18; i++) {
        const k = (pulling * 1.4 + hash(i)) % 1;
        const a = i * 2.4 + k * 4;
        const r = 5.5 * (1 - k);
        const p = on(ground, floor, a, r, 0.3 + k * k * 1.4);
        mote(d, 'earth', p, 0.75 * (1 - k * 0.6), UP, t, i);
      }
      groundRing(d, ground, floor, 5 * (1 - ((fx.age * 1.6) % 1)), 0.2, PALETTE.gravity);
    }
    const fall = (fx.age - 0.9) / 0.6;
    if (fall > 0 && fall < 1) {
      const drop = 1 - fall * fall;
      const rock = copy(floor).add(tmp(5 * drop, 0.8 + 10 * drop, -2 * drop));
      const back = tmp(5, 10, -2).normalize();
      core(d, 'earth', rock, 2.6, back, t, fx.seed);
      for (let i = 1; i < 10; i++) {
        mote(d, 'fire', copy(rock).addScaledVector(back, i * 0.55), 2 * (1 - i / 11), tmp(), t, i);
      }
      ribbonRing(d, rock, back, 1.8, 0.35, PALETTE.gravity);
    }
    if (fx.age >= 1.5) {
      Object.assign(hit, fx);
      hit.element = 'earth';
      hit.position = floor;
      hit.scale = 3.2;
      hit.age = fx.age - 1.5;
      hit.life = fx.life - 1.5;
      burst(d, 'shatter', hit, t, ground);
      burst(d, 'impact', hit, t, ground);
    }
  },

  MIST_VEIL(d, fx, t, ground, floor) {
    const water = PALETTE.water;
    const wind = PALETTE.wind;
    const fade = Math.min(easeOut(fx.age / 0.6), fadeOut(fx, 1));
    for (let i = 0; i < 40; i++) {
      const a = i * 2.39996 + t * (0.12 + 0.1 * hash(i));
      const r = 4 * Math.sqrt((i + 0.5) / 40);
      const size = 1.1 + 1.1 * hash(i + 9);
      const p = on(ground, floor, a, r, 0.5 + 1.3 * hash(i + 4) + 0.15 * Math.sin(t * 1.4 + i));
      d.solid('puff', p, size, size * 0.55, UP, 0, water.core, water.core, water.circle, fade * 0.62);
    }
    for (let s = 0; s < 3; s++) {
      ribbonRing(d, copy(floor).add(tmp(0, 0.6 + s * 0.6, 0)), UP, 3.9 - s * 0.7, 0.2, wind, fade, t * (1.4 + s * 0.5), 2.6);
    }
    groundRing(d, ground, floor, 4.3, 0.18, water, fade);
  },
};

export function reaction(d: Draw, id: ReactionId, fx: Look, t: number, ground: Ground) {
  const floor = copy(fx.position);
  floor.y = ground(floor.x, floor.z);
  PAINTERS[id](d, fx, t, ground, floor);
}
