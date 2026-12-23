// Casting and fixed-step simulation of every delivery and modifier.
import { Vector3 } from 'three';
import type {
  CombatTarget, DeliveryId, GameContext, GameSystem, ModifierId, PartHit, SpellInfo, SpellSpec, Vec3, VfxHandle,
} from '../config/contracts';
import { createSweep } from './collide';
import { createCombat, type Hit } from './combat';
import { createDummies } from './dummies';
import { build, describeSpell, DELIVERY, type Stats } from './tables';

export const MAX_PROJECTILES = 96;
export const MAX_BLASTS = 192;
export const MAX_MINES = 36;
export const MAX_FLASHES = 96;
export const MANA_REGEN = 12;
export const BARRIER_UPKEEP = 8;
const BARRIER_COOLDOWN = 2;
const BARRIER_RECOVERY = 0.2; // fraction of durability per second while down
const BARRIER_MINIMUM = 0.25;
const CRATERS_PER_CAST = 4;
const MINE_LIFE = 20;
const MINE_ARM = 0.4;
const GOLDEN = 2.399963;

const UP = new Vector3(0, 1, 0);

/** Shared by everything one cast creates. */
interface Shot {
  stats: Stats;
  /** Damage of one hit after charge and the player's multiplier. */
  base: number;
  charge: number;
  craters: number;
}

interface Projectile {
  active: boolean;
  shot: Shot;
  position: Vector3;
  previous: Vector3;
  velocity: Vector3;
  direction: Vector3;
  age: number;
  delay: number;
  life: number;
  bounces: number;
  falling: boolean;
  impacted: boolean;
  index: number;
  hit: Set<CombatTarget>;
  handle: VfxHandle | null;
}

interface Blast {
  wait: number;
  center: Vector3;
  radius: number;
  amount: number;
  shot: Shot;
  /** The first burst of an area carries the chain, the vortex and the crater. */
  main: boolean;
  crater: number;
  skip: CombatTarget | null;
}

interface Mine { center: Vector3; radius: number; shot: Shot; age: number; handle: VfxHandle }
interface Flash { handle: VfxHandle; left: number }

export interface SpellOptions {
  /** Charge of a held left button, or null. */
  charge?: () => number | null;
  /** Practice targets in front of the player, until monsters exist. */
  dummies?: boolean;
}

export interface SpellSystem extends GameSystem {
  /** Casts the forged spell towards the crosshair. False if there is not enough mana. */
  cast(charge: number): boolean;
  testFire(): void;
  /** A webcam pose chooses the delivery; `direction` is a unit vector in world space. */
  /** `knots` are the modifiers woven by hand; without any, the forged ones apply. */
  castPose(delivery: DeliveryId, direction: Vec3, charge: number, knots?: readonly ModifierId[]): boolean;
  setPoseBarrier(on: boolean, knots?: readonly ModifierId[]): void;
  describe(spec: SpellSpec): SpellInfo;
  /** Moves projectile visuals between the last two fixed steps. */
  render(alpha: number): void;
  readonly counts: { projectiles: number; blasts: number; mines: number; flashes: number; effects: number };
}

export function createSpells(ctx: GameContext, options: SpellOptions = {}): SpellSystem {
  const { vfx } = ctx;
  const combat = createCombat(ctx);
  const sweep = createSweep(ctx);
  const { player, input } = ctx;
  const projectiles: Projectile[] = [];
  const blasts: Blast[] = [];
  const mines: Mine[] = [];
  const flashes: Flash[] = [];
  let cursor = 0;
  const dummies = options.dummies ? createDummies(ctx) : null;

  const normal = new Vector3();
  const travel = new Vector3();
  const to = new Vector3();
  const eye = new Vector3();
  const look = new Vector3();
  const facing = new Vector3();
  const spot = new Vector3();
  const axis = new Vector3();

  const hand = (out: Vector3) => out.set(
    player.position.x - Math.sin(input.yaw) * 0.6, player.position.y + 1.3,
    player.position.z - Math.cos(input.yaw) * 0.6);

  const spec = (delivery = ctx.forge.delivery, knots: readonly ModifierId[] = []): SpellSpec => ({
    element: input.element,
    delivery,
    modifiers: knots.length ? [knots[0], knots[1] ?? null, knots[2] ?? null] : [...ctx.forge.modifiers],
  });

  const shotFor = (s: SpellSpec, charge: number): Shot => {
    const stats = build(s);
    return {
      stats, charge, craters: CRATERS_PER_CAST,
      base: stats.damage * (0.5 + 0.5 * charge) * player.damageMultiplier,
    };
  };

  const hitOf = (shot: Shot, amount: number, direction?: Vec3): Hit => ({
    element: shot.stats.spec.element,
    amount,
    breakFactor: shot.stats.breakFactor,
    ignoresArmor: shot.stats.n.PIERCE_ARMOR > 0,
    lance: shot.stats.spec.delivery === 'LANCE',
    direction,
  });

  const dig = (shot: Shot, at: Vec3, scale: number) => {
    const [radius, depth] = shot.stats.delivery.crater;
    const ground = ctx.world.heightAt(at.x, at.z);
    if (shot.craters < 1 || at.y - ground > 1.5 || scale <= 0) return;
    const k = scale * shot.stats.size;
    if (combat.crater({ x: at.x, y: ground, z: at.z }, radius * k, depth * k, shot.stats.spec.element)) shot.craters--;
  };

  const flash = (handle: VfxHandle, seconds: number) => {
    if (flashes.length >= MAX_FLASHES) flashes.shift()!.handle.release();
    flashes.push({ handle, left: seconds });
  };

  // ---- blasts ----

  function queue(blast: Blast): void {
    if (blasts.length >= MAX_BLASTS) blasts.shift();
    blasts.push(blast);
  }

  function explode(b: Blast): void {
    const { shot, center, radius } = b;
    const { stats } = shot;
    const delivery = stats.spec.delivery;
    vfx.burst(delivery === 'SHATTER' ? 'shatter' : delivery === 'NOVA' ? 'nova' : 'impact',
      stats.spec.element, center, radius);
    const caught = new Set<CombatTarget>();
    if (b.skip) caught.add(b.skip);
    for (const target of combat.within(center, radius)) {
      if (target === b.skip) continue;
      caught.add(target);
      to.copy(target.position).sub(center).normalize();
      combat.hit(target, hitOf(shot, b.amount, to.clone()));
    }
    dig(shot, center, b.crater);
    if (b.main && delivery === 'SHATTER') combat.impulse(0.7);
    if (!b.main || stats.delivery.kind !== 'area') return;
    if (stats.n.GRAVITY_VORTEX) vortexAt(shot, center);
    if (stats.n.CHAIN_CATALYST) {
      combat.chain(center, 2 * stats.n.CHAIN_CATALYST, hitOf(shot, b.amount * 0.6), caught);
    }
  }

  const vortexAt = (shot: Shot, at: Vec3) => {
    const n = shot.stats.n.GRAVITY_VORTEX;
    if (n) combat.vortex(at, 4.5 + 1.5 * n, 5 * n, 1.2);
  };

  /** One area burst with its BOUNCE_2 repeats and DELAY_NOVA follow-ups. */
  function detonate(shot: Shot, center: Vector3, radius: number): void {
    const { n } = shot.stats;
    const add = (wait: number, share: number, grow: number, main: boolean, crater: number) => queue({
      wait, center: center.clone(), radius: radius * grow, amount: shot.base * share, shot, main, crater, skip: null,
    });
    // Smaller split areas leave smaller craters.
    add(0, 1, 1, true, 0.6 ** n.SPLIT_3);
    for (let k = 1; k <= 2 * n.BOUNCE_2; k++) add(0.35 * k, 0.6 ** k, 1, false, 0);
    for (let k = 1; k <= n.DELAY_NOVA; k++) add(0.8 * k, 0.5, 1.25, false, 0.4);
  }

  /** Turns a unit direction into its ricochet, which favours a fresh target that is roughly ahead. */
  function ricochet(direction: Vector3, surface: Vector3, from: Vec3, skip: ReadonlySet<CombatTarget>): void {
    direction.reflect(surface);
    let best = 12;
    spot.copy(direction);
    for (const target of ctx.targets) {
      if (!target.alive || skip.has(target)) continue;
      to.copy(target.position).sub(from);
      const distance = to.length();
      if (distance < best && spot.angleTo(to) < 1) {
        best = distance;
        direction.copy(to).divideScalar(distance);
      }
    }
  }

  // ---- projectiles ----

  function release(p: Projectile): void {
    p.handle?.release();
    p.handle = null;
    p.active = false;
    p.hit.clear();
  }

  function launch(shot: Shot, from: Vector3, direction: Vector3, speed: number, delay: number, index: number): void {
    let p = projectiles[cursor];
    if (!p) {
      p = projectiles[cursor] = {
        active: false, shot, position: new Vector3(), previous: new Vector3(), velocity: new Vector3(),
        direction: new Vector3(), age: 0, delay: 0, life: 0, bounces: 0, falling: false, impacted: false, index: 0,
        hit: new Set(), handle: null,
      };
    }
    cursor = (cursor + 1) % MAX_PROJECTILES;
    release(p); // the oldest one gives way when the pool is full
    p.active = true;
    p.shot = shot;
    p.position.copy(from);
    p.previous.copy(from);
    p.direction.copy(direction);
    p.velocity.copy(direction).multiplyScalar(speed);
    p.age = 0;
    p.delay = delay;
    p.life = Math.min(5, shot.stats.delivery.range / speed);
    p.bounces = 2 * shot.stats.n.BOUNCE_2;
    p.falling = p.impacted = false;
    p.index = index;
  }

  /** DELAY_NOVA and GRAVITY_VORTEX happen once, where the projectile first lands. */
  function firstImpact(p: Projectile): void {
    if (p.impacted) return;
    p.impacted = true;
    const { shot } = p;
    vortexAt(shot, p.position);
    for (let k = 1; k <= shot.stats.n.DELAY_NOVA; k++) {
      queue({
        wait: 0.8 * k, center: p.position.clone(), radius: 3 * shot.stats.size, amount: shot.base * 0.5, shot,
        main: false, crater: 0.6, skip: null,
      });
    }
  }

  function splash(p: Projectile, skip: CombatTarget | null): void {
    const { shot } = p;
    if (!shot.stats.delivery.splash) return;
    explode({
      wait: 0, center: p.position.clone(), radius: shot.stats.delivery.splash * shot.stats.size, amount: shot.base,
      shot, main: false, crater: 0, skip,
    });
  }

  function steer(p: Projectile, speed: number, dt: number): void {
    const n = p.shot.stats.n.HOMING_ARC;
    const target = n ? combat.nearest(p.position, 30, p.hit) : null;
    if (!target) return;
    to.copy(target.position).sub(p.position).normalize();
    travel.copy(p.velocity).normalize();
    const angle = travel.angleTo(to);
    if (angle < 1e-3) return;
    axis.crossVectors(travel, to);
    if (axis.lengthSq() < 1e-8) axis.copy(UP);
    travel.applyAxisAngle(axis.normalize(), Math.min(angle, 3.5 * n * dt));
    p.velocity.copy(travel).multiplyScalar(speed);
  }

  function bounce(p: Projectile, surface: Vector3): void {
    const speed = p.velocity.length();
    ricochet(p.velocity.normalize(), surface, p.position, p.hit);
    p.velocity.multiplyScalar(speed);
  }

  function fly(p: Projectile, dt: number): void {
    const { shot } = p;
    const { stats } = shot;
    if (p.delay > 0) {
      p.delay -= dt;
      return;
    }
    p.handle ??= vfx.attach(stats.delivery.vfx, stats.spec.element, p.position, p.direction, stats.size);
    p.previous.copy(p.position);
    if ((p.age += dt) > p.life) {
      firstImpact(p);
      return release(p);
    }
    if (p.falling) p.velocity.y -= 18 * dt;
    steer(p, p.velocity.length(), dt);

    let remaining = p.velocity.length() * dt;
    // Several legs per step, so a ricochet or a pierce never skips what comes next.
    for (let leg = 0; leg < 6 && remaining > 1e-4; leg++) {
      travel.copy(p.velocity).normalize();
      p.direction.copy(travel);
      const wall = sweep(p.position, travel, remaining, normal);
      let target: CombatTarget | null = null;
      let part: PartHit | null = null;
      let reach = Math.min(remaining, wall);
      for (const candidate of ctx.targets) {
        if (!candidate.alive || p.hit.has(candidate)) continue;
        const found = candidate.raycast(p.position, travel, reach, stats.delivery.radius * stats.size);
        if (found && found.distance <= reach) [target, part, reach] = [candidate, found, found.distance];
      }

      if (target && part) {
        p.position.addScaledVector(travel, reach);
        remaining -= reach;
        p.hit.add(target);
        const center = new Vector3().copy(target.position);
        combat.hit(target, {
          ...hitOf(shot, shot.base, travel.clone()), partId: part.partId, weak: part.isWeakPoint,
          position: part.position,
        });
        if (stats.spec.delivery === 'LANCE' && shot.charge > 0.8) combat.impulse(0.5);
        splash(p, target);
        firstImpact(p);
        if (stats.n.CHAIN_CATALYST) {
          combat.chain(center, 2 * stats.n.CHAIN_CATALYST, hitOf(shot, shot.base * 0.6), p.hit);
        }
        if (stats.n.PIERCE_ARMOR) continue;
        if (p.bounces < 1) return release(p);
        p.bounces--;
        bounce(p, axis.copy(p.position).sub(center).normalize());
      } else if (wall <= remaining) {
        p.position.addScaledVector(travel, wall);
        remaining -= wall;
        splash(p, null);
        dig(shot, p.position, stats.spec.delivery === 'RAIN' && p.index % 3 ? 0 : 0.7 ** stats.n.SPLIT_3);
        firstImpact(p);
        if (p.bounces < 1) return release(p);
        p.bounces--;
        bounce(p, normal);
        if (stats.spec.delivery === 'RAIN') p.velocity.multiplyScalar(0.35); // drops hop, they do not fly off
        p.age = 0;
        // A ricochet arcs back down and scatters, so straight drops do not retrace their path.
        p.falling = true;
        p.velocity.x += Math.cos(p.index * GOLDEN) * 3;
        p.velocity.z += Math.sin(p.index * GOLDEN) * 3;
        p.position.addScaledVector(normal, 0.05);
        p.hit.clear();
      } else {
        p.position.addScaledVector(travel, remaining);
        remaining = 0;
      }
    }
  }

  // ---- rays ----

  function beam(shot: Shot, from: Vector3, direction: Vector3): void {
    const { stats } = shot;
    const origin = from.clone();
    const dir = direction.clone();
    const n = stats.n;
    if (n.HOMING_ARC) {
      const target = combat.nearest(origin, stats.delivery.range);
      if (target) {
        to.copy(target.position).sub(origin).normalize();
        const angle = dir.angleTo(to);
        if (angle > 1e-3 && angle < 1.2) {
          dir.applyAxisAngle(axis.crossVectors(dir, to).normalize(), Math.min(angle, 0.35 * n.HOMING_ARC));
        }
      }
    }

    const caught = new Set<CombatTarget>();
    let left = stats.delivery.range;
    let impacted = false;
    for (let segment = 0; segment <= 2 * n.BOUNCE_2 && left > 0.5; segment++) {
      const wall = sweep(origin, dir, left, normal);
      let end = Math.min(left, wall);
      const found: [CombatTarget, PartHit][] = [];
      for (const target of ctx.targets) {
        if (!target.alive || caught.has(target)) continue;
        const part = target.raycast(origin, dir, end, stats.delivery.radius * stats.size);
        if (part) found.push([target, part]);
      }
      found.sort((a, b) => a[1].distance - b[1].distance);
      let stopped: CombatTarget | null = null;
      const center = new Vector3();
      for (const [target, part] of found) {
        caught.add(target);
        center.copy(target.position);
        combat.hit(target, {
          ...hitOf(shot, shot.base, dir.clone()), partId: part.partId, weak: part.isWeakPoint, position: part.position,
        });
        if (n.CHAIN_CATALYST) combat.chain(center, 2 * n.CHAIN_CATALYST, hitOf(shot, shot.base * 0.6), caught);
        if (!n.PIERCE_ARMOR) {
          stopped = target;
          end = part.distance;
          break;
        }
      }
      flash(vfx.attach('beam', stats.spec.element, origin, dir, end), 0.25);
      origin.addScaledVector(dir, end);
      left -= end;
      const walled = !stopped && wall <= end;
      if (walled) dig(shot, origin, 0.7 ** n.SPLIT_3);
      if (!impacted) {
        impacted = true;
        vortexAt(shot, origin);
        for (let k = 1; k <= n.DELAY_NOVA; k++) {
          queue({
            wait: 0.8 * k, center: origin.clone(), radius: 3 * stats.size, amount: shot.base * 0.5, shot,
            main: false, crater: 0.6, skip: null,
          });
        }
      }
      if (stopped) ricochet(dir, axis.copy(origin).sub(center).normalize(), origin, caught);
      else if (walled) {
        origin.addScaledVector(normal, 0.05);
        ricochet(dir, normal, origin, caught);
      } else return;
    }
  }

  // ---- areas ----

  function area(shot: Shot, aim: Vector3): void {
    const { stats } = shot;
    const { n, delivery } = stats;
    const id = stats.spec.delivery;
    const center = new Vector3(player.position.x, player.position.y + 1, player.position.z);
    if (id !== 'NOVA') {
      // Placed where the player aims, no further than the range.
      to.set(aim.x - player.position.x, 0, aim.z - player.position.z);
      if (to.length() > delivery.range) to.setLength(delivery.range);
      center.x += to.x;
      center.z += to.z;
      center.y = ctx.world.heightAt(center.x, center.z) + 0.3;
    }
    if (n.HOMING_ARC) {
      const target = combat.nearest(center, 14);
      if (target) {
        to.set(target.position.x - center.x, 0, target.position.z - center.z);
        if (to.length() > 6 * n.HOMING_ARC) to.setLength(6 * n.HOMING_ARC);
        center.add(to);
        if (id !== 'NOVA') center.y = ctx.world.heightAt(center.x, center.z) + 0.3;
      }
    }

    const radius = delivery.radius * stats.size * 0.6 ** n.SPLIT_3;
    for (let i = 0; i < stats.count; i++) {
      const at = center.clone();
      if (stats.count > 1) {
        const r = delivery.radius * stats.size * 0.9 * Math.sqrt((i + 0.5) / stats.count);
        at.x += Math.cos(i * GOLDEN) * r;
        at.z += Math.sin(i * GOLDEN) * r;
        if (id !== 'NOVA') at.y = ctx.world.heightAt(at.x, at.z) + 0.3;
      }
      if (id === 'MINE') {
        if (mines.length >= MAX_MINES) mines.shift()!.handle.release();
        const handle = vfx.attach('mine', stats.spec.element, at, UP, stats.size * 0.75 ** n.SPLIT_3);
        mines.push({ center: at, radius, shot, age: 0, handle });
      } else detonate(shot, at, radius);
    }
    // `scale` is a size multiplier; about 0.7 per unit of blast radius keeps the circle at the blast's edge.
    const ring = delivery.radius * stats.size * 0.7;
    if (id !== 'MINE') flash(vfx.attach('circle', stats.spec.element, center, UP, ring), 0.6);
  }

  function updateMines(dt: number): void {
    for (let i = mines.length - 1; i >= 0; i--) {
      const mine = mines[i];
      mine.age += dt;
      const trip = mine.age >= MINE_ARM && combat.touches(mine.center, mine.radius * 0.45);
      if (!trip && mine.age < MINE_LIFE) continue;
      mines.splice(i, 1);
      mine.handle.release();
      if (trip) detonate(mine.shot, mine.center, mine.radius);
    }
  }

  // ---- barrier ----

  const barrier = {
    up: false,
    shot: null as Shot | null,
    integrity: 1,
    cooldown: 0,
    latched: false,
    timed: 0,
    pose: false,
    knots: [] as readonly ModifierId[],
    last: 0,
    reflects: 0,
    retaliate: 0,
    shields: [] as VfxHandle[],
  };

  function face(shot: Shot): Vector3 {
    facing.set(-Math.sin(input.yaw), 0, -Math.cos(input.yaw));
    if (shot.stats.n.HOMING_ARC) {
      const target = combat.nearest(player.position, 20);
      if (target) {
        facing.set(target.position.x - player.position.x, 0, target.position.z - player.position.z).normalize();
      }
    }
    return facing;
  }

  function raise(shot: Shot, free: boolean): boolean {
    const { stats } = shot;
    if (barrier.cooldown > 0 || barrier.integrity < BARRIER_MINIMUM) return false;
    if (!free && player.mana < stats.manaCost) return false;
    if (!free) player.mana -= stats.manaCost;
    barrier.up = true;
    barrier.shot = shot;
    player.barrier = barrier.last = stats.durability * barrier.integrity;
    barrier.reflects = 2 * stats.n.BOUNCE_2;
    barrier.retaliate = 0;
    const origin = hand(spot);
    face(shot);
    for (let i = 0; i < stats.count; i++) {
      barrier.shields.push(vfx.attach('barrier', stats.spec.element, origin, facing,
        stats.size * (stats.count > 1 ? 0.45 : 1)));
    }
    ctx.events.dispatchEvent({
      type: 'spell:cast', spell: stats.spec, origin: origin.clone(), direction: facing.clone(), charge: shot.charge,
    });
    // Shield bash: whatever is pressed against the front when it goes up.
    for (const target of combat.within(player.position, stats.delivery.radius * stats.size)) {
      to.set(target.position.x - player.position.x, 0, target.position.z - player.position.z).normalize();
      if (to.dot(face(shot)) > 0.3) combat.hit(target, hitOf(shot, shot.base, to.clone()));
    }
    return true;
  }

  function drop(broken: boolean): void {
    const shot = barrier.shot!;
    const { n } = shot.stats;
    barrier.integrity = broken ? 0 : Math.min(1, Math.max(0, player.barrier) / shot.stats.durability);
    if (broken) barrier.cooldown = BARRIER_COOLDOWN;
    barrier.up = false;
    barrier.timed = 0;
    player.barrier = 0;
    for (const shield of barrier.shields) shield.release();
    barrier.shields.length = 0;
    for (let k = 0; k < n.DELAY_NOVA; k++) {
      queue({
        wait: 0.4 * k, center: new Vector3().copy(player.position).setY(player.position.y + 1),
        radius: (4 + k) * shot.stats.size, amount: shot.base * 1.5, shot, main: false, crater: 0, skip: null,
      });
    }
  }

  /** Entities lower `player.barrier`; each fall is a blocked attack. */
  function blocked(shot: Shot): void {
    const { n } = shot.stats;
    if (barrier.reflects > 0) {
      // The contracts do not say what was blocked, so the reflection is our own bolt at the nearest attacker.
      barrier.reflects--;
      const from = hand(new Vector3());
      const target = combat.nearest(from, 20);
      const direction = target ? new Vector3().copy(target.position).sub(from).normalize() : face(shot).clone();
      launch({ ...shot, stats: { ...shot.stats, delivery: DELIVERY.ARROW, spec: { ...shot.stats.spec, delivery: 'ARROW' },
        n: { ...shot.stats.n, BOUNCE_2: 0 } } }, from, direction, DELIVERY.ARROW.speed, 0, 0);
    }
    if (n.CHAIN_CATALYST && barrier.retaliate <= 0) {
      barrier.retaliate = 0.5;
      combat.chain(player.position, 2 * n.CHAIN_CATALYST, hitOf(shot, shot.base), new Set());
    }
  }

  function updateBarrier(dt: number): void {
    const want = input.barrier || barrier.pose || barrier.timed > 0;
    barrier.cooldown = Math.max(0, barrier.cooldown - dt);
    if (!want) barrier.latched = false;
    if (!barrier.up) {
      if (barrier.cooldown <= 0) barrier.integrity = Math.min(1, barrier.integrity + BARRIER_RECOVERY * dt);
      player.mana = Math.min(player.maxMana, player.mana + MANA_REGEN * dt);
      // Without the mana the button has to be pressed again, so a held button does not retry every step.
      if (want && !barrier.latched && barrier.cooldown <= 0 && barrier.integrity >= BARRIER_MINIMUM) {
        barrier.latched = !raise(shotFor(spec('BARRIER', barrier.pose ? barrier.knots : []), 1), false);
      }
      return;
    }

    const shot = barrier.shot!;
    const { stats } = shot;
    if (player.barrier < barrier.last) blocked(shot);
    barrier.last = player.barrier;
    barrier.retaliate -= dt;
    player.mana = Math.max(0, player.mana - BARRIER_UPKEEP * dt);
    const broken = player.barrier <= 0;
    if (broken || player.mana <= 0) {
      barrier.latched = true; // release the button before raising it again
      return drop(broken);
    }
    if (barrier.timed > 0) barrier.timed -= dt;
    if (!(input.barrier || barrier.pose || barrier.timed > 0)) return drop(false);

    face(shot);
    if (stats.n.GRAVITY_VORTEX) {
      spot.copy(player.position).addScaledVector(facing, 2).setY(player.position.y + 1);
      for (const target of ctx.targets) {
        to.copy(target.position).sub(player.position);
        if (target.alive && to.length() < 9 && to.dot(facing) > 0) {
          target.pull(spot, 2.5 * stats.n.GRAVITY_VORTEX, dt);
        }
      }
    }
    const count = barrier.shields.length;
    for (let i = 0; i < count; i++) {
      spot.copy(player.position).addScaledVector(facing, 1.1);
      spot.y += 1.1;
      if (count > 1) {
        const a = (i / count) * Math.PI * 2 + combat.time * 2;
        spot.x += Math.cos(a) * facing.z * 1.1;
        spot.z -= Math.cos(a) * facing.x * 1.1;
        spot.y += Math.sin(a) * 0.9;
      }
      barrier.shields[i].set(spot, facing, stats.size * (count > 1 ? 0.45 : 1));
    }
  }

  // ---- casting ----

  /** Where the crosshair points: the first target or surface along the camera ray, past the player. */
  function crosshair(origin: Vector3): Vector3 {
    ctx.camera.getWorldPosition(eye);
    ctx.camera.getWorldDirection(look);
    eye.addScaledVector(look, Math.max(0, to.copy(origin).sub(eye).dot(look)));
    return along(eye, look);
  }

  function along(from: Vector3, direction: Vector3): Vector3 {
    let reach = Math.min(60, sweep(from, direction, 60, normal));
    for (const target of ctx.targets) {
      const found = target.alive && target.raycast(from, direction, reach, 0);
      if (found) reach = Math.min(reach, found.distance);
    }
    return from.clone().addScaledVector(direction, reach);
  }

  function fire(s: SpellSpec, charge: number, origin: Vector3, aim: Vector3, free: boolean): boolean {
    const shot = shotFor(s, charge);
    const { stats } = shot;
    const kind = stats.delivery.kind;
    if (kind === 'barrier') {
      if (!barrier.up && !raise(shot, free)) return false;
      barrier.timed = 1.5 + 2.5 * charge;
      return true;
    }
    if (!free) {
      if (player.mana < stats.manaCost) return false;
      player.mana -= stats.manaCost;
    }
    const direction = aim.clone().sub(origin).normalize();
    ctx.events.dispatchEvent({
      type: 'spell:cast', spell: s, origin: origin.clone(), direction: direction.clone(), charge,
    });

    if (kind === 'area') area(shot, aim);
    else if (s.delivery === 'RAIN') {
      to.set(aim.x - player.position.x, 0, aim.z - player.position.z);
      if (to.length() > stats.delivery.range) to.setLength(stats.delivery.range);
      const x = player.position.x + to.x;
      const z = player.position.z + to.z;
      const sky = Math.max(ctx.world.heightAt(x, z), aim.y - 1) + 14;
      const down = new Vector3(0, -1, 0);
      for (let i = 0; i < stats.count; i++) {
        const r = 2.8 * stats.size * Math.sqrt(i / stats.count);
        launch(shot, new Vector3(x + Math.cos(i * GOLDEN) * r, sky, z + Math.sin(i * GOLDEN) * r), down,
          stats.speed, (i / stats.count) * 0.6, i);
      }
    } else {
      // ARROW gains the most from charge: speed and break as well as damage.
      const arrow = s.delivery === 'ARROW';
      const speed = arrow ? stats.speed * (0.6 + 0.8 * charge) : stats.speed;
      if (arrow) shot.stats = { ...stats, breakFactor: stats.breakFactor * (0.5 + charge) };
      const spread = Math.min(0.12, 1.2 / stats.count);
      for (let i = 0; i < stats.count; i++) {
        const fan = direction.clone().applyAxisAngle(UP, (i - (stats.count - 1) / 2) * spread);
        if (kind === 'ray') beam(shot, origin, fan);
        else launch(shot, origin, fan, speed, 0, i);
      }
    }
    return true;
  }

  const forged = (charge: number, free: boolean) => {
    const origin = hand(new Vector3());
    return fire(spec(), charge, origin, crosshair(origin), free);
  };

  // ---- charging visuals ----

  let circle: VfxHandle | null = null;
  let bow: VfxHandle | null = null;

  function updateCharge(): void {
    const charge = options.charge?.() ?? null;
    if (charge === null) {
      circle?.release();
      bow?.release();
      circle = bow = null;
      return;
    }
    spot.set(player.position.x, player.position.y + 0.1, player.position.z);
    circle ??= vfx.attach('circle', input.element, spot, UP, 1.4);
    circle.set(spot, UP, 1.4);
    circle.setCharge(charge);
    if (ctx.forge.delivery !== 'ARROW') return;
    hand(spot);
    facing.set(-Math.sin(input.yaw), -Math.sin(input.pitch), -Math.cos(input.yaw)).normalize();
    bow ??= vfx.attach('bow', input.element, spot, facing, 1);
    bow.set(spot, facing, 1);
    bow.setCharge(charge);
  }

  return {
    cast: (charge) => forged(Math.min(1, Math.max(0, charge)), false),
    testFire: () => void forged(1, true),
    castPose(delivery, direction, charge, knots) {
      const origin = hand(new Vector3());
      const aim = along(origin, new Vector3().copy(direction).normalize());
      return fire(spec(delivery, knots), Math.min(1, Math.max(0, charge)), origin, aim, false);
    },
    setPoseBarrier(on, knots = []) {
      barrier.pose = on;
      barrier.knots = knots;
    },
    describe: (s) => describeSpell(s, player.damageMultiplier),

    update(dt) {
      dummies?.update(dt);
      combat.update(dt);
      updateBarrier(dt);
      updateCharge();
      updateMines(dt);
      for (const p of projectiles) if (p.active) fly(p, dt);
      // Blasts queued while exploding wait for the next step.
      for (let i = 0, n = blasts.length; i < n; i++) {
        const blast = blasts[i];
        if ((blast.wait -= dt) <= 0) explode(blast);
      }
      for (let i = blasts.length - 1; i >= 0; i--) if (blasts[i].wait <= 0) blasts.splice(i, 1);
      for (let i = flashes.length - 1; i >= 0; i--) {
        if ((flashes[i].left -= dt) > 0) continue;
        flashes[i].handle.release();
        flashes.splice(i, 1);
      }
    },

    render(alpha) {
      for (const p of projectiles) {
        if (!p.active || !p.handle) continue;
        p.handle.set(spot.lerpVectors(p.previous, p.position, alpha), p.direction, p.shot.stats.size);
      }
    },

    get counts() {
      return {
        projectiles: projectiles.reduce((n, p) => n + Number(p.active), 0),
        blasts: blasts.length, mines: mines.length, flashes: flashes.length, effects: combat.active,
      };
    },

    dispose() {
      for (const p of projectiles) release(p);
      for (const mine of mines) mine.handle.release();
      for (const f of flashes) f.handle.release();
      for (const shield of barrier.shields) shield.release();
      circle?.release();
      bow?.release();
      circle = bow = null;
      blasts.length = mines.length = flashes.length = barrier.shields.length = 0;
      if (barrier.up) player.barrier = 0;
      barrier.up = false;
      combat.dispose();
      dummies?.dispose();
    },
  };
}
