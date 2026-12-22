// Damage, elemental reactions and everything a hit leaves behind.
import { Vector3 } from 'three';
import type { CombatTarget, GameContext, ReactionId, Vec3 } from '../config/contracts';
import type { ElementId } from '../config/elements';
import { matchup, reactionFor, SHATTER_MULTIPLIER, THERMAL_MULTIPLIER, WEAK_POINT } from './tables';

export const AURA_SECONDS = 4;
export const IMMUNE_SECONDS = 1;
export const FREEZE_SECONDS = 2.5;
export const MAX_EFFECTS = 16;
const ARC_TARGETS = 4;
const ARC_RANGE = 8;
const ARC_RANGE_WET = 13;

const CRATER_SCALE: Record<ElementId, number> = {
  earth: 1.3, gravity: 1.2, fire: 1, lightning: 0.9, ice: 0.8, water: 0.7, wind: 0.6,
};

export interface Hit {
  element: ElementId;
  /** Damage before matchup, weak point and reaction. */
  amount: number;
  breakFactor: number;
  ignoresArmor?: boolean;
  weak?: boolean;
  partId?: string | null;
  position?: Vec3;
  direction?: Vec3;
  /** LANCE shatters the frozen. */
  lance?: boolean;
  /** Damage made by a reaction neither leaves nor consumes an element, so nothing can loop. */
  inert?: boolean;
}

interface Aura { element: ElementId | null; until: number; immuneUntil: number; frozenUntil: number }

interface Effect {
  reaction: ReactionId;
  position: Vector3;
  velocity: Vector3;
  left: number;
  wait: number;
  ticks: number;
  damage: number;
}

interface Vortex { position: Vector3; left: number; radius: number; strength: number }

export type Combat = ReturnType<typeof createCombat>;

export function createCombat(ctx: GameContext) {
  const auras = new Map<CombatTarget, Aura>();
  const effects: Effect[] = [];
  const vortices: Vortex[] = [];
  let time = 0;
  let craterTokens = 10;
  let impulseAt = -1;

  const alive = (target: CombatTarget) => target.alive && ctx.targets.has(target);

  /** A copy, because a hit may add or remove targets. */
  const within = (center: Vec3, radius: number) => {
    const found: CombatTarget[] = [];
    for (const target of ctx.targets) {
      if (!target.alive) continue;
      const p = target.position;
      if (Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z) <= radius + target.radius) found.push(target);
    }
    return found;
  };

  const touches = (center: Vec3, radius: number) => {
    for (const target of ctx.targets) {
      const p = target.position;
      const reach = radius + target.radius;
      if (target.alive && Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z) <= reach) return true;
    }
    return false;
  };

  const nearest = (from: Vec3, range: number, skip?: ReadonlySet<CombatTarget>): CombatTarget | null => {
    let best: CombatTarget | null = null;
    let distance = range;
    for (const target of ctx.targets) {
      if (!target.alive || skip?.has(target)) continue;
      const p = target.position;
      const away = Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z);
      if (away <= distance) [best, distance] = [target, away];
    }
    return best;
  };

  /** Craters are rate limited: each one rebuilds terrain and throws debris. */
  const crater = (position: Vec3, radius: number, depth: number, element: ElementId, forced = false) => {
    if (radius <= 0 || (craterTokens < 1 && !forced)) return false;
    craterTokens = Math.max(0, craterTokens - 1);
    const k = CRATER_SCALE[element];
    ctx.events.dispatchEvent({
      type: 'terrain:impact', position: { x: position.x, y: position.y, z: position.z },
      radius: radius * k, depth: depth * k, element,
    });
    return true;
  };

  const impulse = (shake: number) => {
    if (time - impulseAt < 0.15) return;
    impulseAt = time;
    ctx.events.dispatchEvent({ type: 'camera:impulse', hitStopSeconds: 0.05, shake });
  };

  const vortex = (position: Vec3, radius: number, strength: number, seconds: number) => {
    // Split projectiles landing together make one vortex, not a stack of them.
    if (vortices.some((v) => v.left > seconds - 0.4 && v.position.distanceTo(position) < 2.5)) return;
    if (vortices.length >= MAX_EFFECTS) vortices.shift();
    vortices.push({ position: new Vector3().copy(position), left: seconds, radius, strength });
  };

  const effect = (reaction: ReactionId, position: Vec3, left: number, wait: number, damage: number, direction?: Vec3) => {
    if (effects.length >= MAX_EFFECTS) effects.shift();
    const velocity = new Vector3(direction?.x ?? 0, 0, direction?.z ?? 0).normalize().multiplyScalar(3);
    effects.push({ reaction, position: new Vector3().copy(position), velocity, left, wait, ticks: 0, damage });
  };

  function aura(target: CombatTarget): Aura {
    let state = auras.get(target);
    if (!state) auras.set(target, state = { element: null, until: 0, immuneUntil: 0, frozenUntil: 0 });
    return state;
  }

  function hit(target: CombatTarget, spell: Hit): number {
    if (!alive(target)) return 0;
    let reaction: ReactionId | null = null;
    let multiplier = 1;
    let shattered = false;
    if (!spell.inert) {
      const state = aura(target);
      if (state.frozenUntil > time && (spell.element === 'earth' || spell.lance)) {
        shattered = true;
        multiplier = SHATTER_MULTIPLIER;
        state.frozenUntil = 0;
        state.element = null;
        target.applyStatus('frozen', 0);
      } else {
        if (state.element && state.until > time && state.immuneUntil <= time) {
          reaction = reactionFor(state.element, spell.element);
        }
        if (reaction) {
          state.element = null;
          state.immuneUntil = time + IMMUNE_SECONDS;
          if (reaction === 'THERMAL_SHOCK') multiplier = THERMAL_MULTIPLIER;
        } else {
          state.element = spell.element;
          state.until = time + AURA_SECONDS;
        }
      }
    }

    const amount = spell.amount * matchup(spell.element, target.element) * (spell.weak ? WEAK_POINT : 1) * multiplier;
    const position = new Vector3().copy(spell.position ?? target.position);
    const push = new Vector3().copy(spell.direction ?? { x: 0, y: 0, z: 0 }).multiplyScalar(spell.breakFactor * 2);
    const heart = new Vector3().copy(target.position); // the target may die and move
    target.applyHit({
      amount,
      breakDamage: amount * spell.breakFactor * (reaction === 'THERMAL_SHOCK' ? 4 : 1),
      element: spell.element,
      partId: spell.partId ?? null,
      ignoresArmor: spell.ignoresArmor ?? false,
      impulse: push,
    });
    ctx.events.dispatchEvent({
      type: 'damage:dealt', targetId: target.id, amount, element: spell.element, position, isCrit: !!spell.weak,
    });
    if (shattered || (reaction === 'THERMAL_SHOCK') || amount >= 60) impulse(Math.min(1, amount / 100));
    if (reaction) react(reaction, target, heart, spell);
    return amount;
  }

  function react(reaction: ReactionId, target: CombatTarget, at: Vector3, spell: Hit) {
    ctx.events.dispatchEvent({ type: 'reaction:triggered', reaction, position: at.clone() });
    const power = spell.amount;
    switch (reaction) {
      case 'DEEP_FREEZE':
        if (!alive(target)) return;
        aura(target).frozenUntil = time + FREEZE_SECONDS;
        target.applyStatus('frozen', FREEZE_SECONDS);
        return;
      case 'ELECTRO_CHAIN': return arc(target, at, power * 0.6);
      case 'THERMAL_SHOCK': return; // the burst is the multiplier on the triggering hit
      case 'FIRE_TORNADO': return effect(reaction, at, 3, 0, power * 0.3, spell.direction);
      case 'CRYSTAL_RESONANCE': return effect(reaction, at, 1.6, 0.5, power * 0.4);
      case 'MIST_VEIL': return effect(reaction, at, 5, 0, 0);
      case 'METEOR_SINGULARITY':
        vortex(at, 8, 6, 1.5);
        return effect(reaction, at, 1.5, 1.5, power * 2);
    }
  }

  function arc(source: CombatTarget, from: Vector3, amount: number) {
    const visited = new Set([source]);
    const at = from.clone();
    for (let jump = 0; jump < ARC_TARGETS; jump++) {
      let next: CombatTarget | null = null;
      let distance = Infinity;
      for (const target of ctx.targets) {
        if (!target.alive || visited.has(target)) continue;
        const away = at.distanceTo(target.position as Vector3);
        const state = auras.get(target);
        const wet = state?.element === 'water' && state.until > time;
        if (away <= (wet ? ARC_RANGE_WET : ARC_RANGE) && away < distance) [next, distance] = [target, away];
      }
      if (!next) return;
      visited.add(next);
      at.copy(next.position);
      hit(next, { element: 'lightning', amount, breakFactor: 1, inert: true });
    }
  }

  /** CHAIN_CATALYST: hop from target to nearest new target. Jumps never split or chain again. */
  function chain(from: Vec3, jumps: number, spell: Hit, skip: ReadonlySet<CombatTarget>): void {
    const visited = new Set(skip);
    const at = new Vector3().copy(from);
    for (let i = 0; i < jumps; i++) {
      const next = nearest(at, 10, visited);
      if (!next) return;
      visited.add(next);
      at.copy(next.position);
      hit(next, { ...spell, partId: null, weak: false, position: undefined });
    }
  }

  function tick(e: Effect): void {
    if (e.reaction === 'FIRE_TORNADO') {
      e.wait = 0.5;
      for (const target of within(e.position, 3)) {
        hit(target, { element: 'fire', amount: e.damage, breakFactor: 0.5, inert: true });
        if (alive(target)) target.applyStatus('lifted', 0.6);
      }
    } else if (e.reaction === 'MIST_VEIL') {
      e.wait = 0.25;
      for (const target of within(e.position, 5)) target.applyStatus('blinded', 0.4);
    } else if (e.reaction === 'CRYSTAL_RESONANCE') {
      e.wait = e.ticks < 2 ? 0.5 : Infinity;
      for (const target of within(e.position, 2.5 + e.ticks)) {
        hit(target, { element: 'earth', amount: e.damage, breakFactor: 1.5, inert: true });
      }
    } else {
      e.wait = Infinity; // the meteor lands
      const ground = { x: e.position.x, y: ctx.world.heightAt(e.position.x, e.position.z), z: e.position.z };
      for (const target of within(e.position, 6)) {
        hit(target, { element: 'gravity', amount: e.damage, breakFactor: 3, inert: true });
      }
      crater(ground, 5.5, 2.4, 'gravity', true);
      impulse(1);
    }
    e.ticks++;
  }

  return {
    hit, chain, crater, impulse, vortex, within, touches, nearest, alive,
    get time() {
      return time;
    },
    get active() {
      return effects.length + vortices.length;
    },
    get tracked() {
      return auras.size;
    },

    update(dt: number) {
      time += dt;
      craterTokens = Math.min(10, craterTokens + 6 * dt);
      for (const [target, state] of auras) {
        const spent = state.until <= time && state.immuneUntil <= time && state.frozenUntil <= time;
        if (spent || !alive(target)) auras.delete(target);
      }
      for (let i = vortices.length - 1; i >= 0; i--) {
        const v = vortices[i];
        for (const target of ctx.targets) {
          if (target.alive && v.position.distanceTo(target.position as Vector3) <= v.radius + target.radius) {
            target.pull(v.position, v.strength, dt);
          }
        }
        if ((v.left -= dt) <= 0) vortices.splice(i, 1);
      }
      for (let i = 0; i < effects.length; i++) {
        const e = effects[i];
        if (e.reaction === 'FIRE_TORNADO') {
          e.position.addScaledVector(e.velocity, dt);
          for (const target of ctx.targets) {
            if (target.alive && e.position.distanceTo(target.position as Vector3) <= 3 + target.radius) {
              target.pull(e.position, 4, dt);
            }
          }
        }
        e.wait -= dt;
        e.left -= dt;
        if (e.wait <= 1e-9) tick(e);
      }
      for (let i = effects.length - 1; i >= 0; i--) if (effects[i].left <= 0) effects.splice(i, 1);
    },

    dispose() {
      auras.clear();
      effects.length = vortices.length = 0;
    },
  };
}
