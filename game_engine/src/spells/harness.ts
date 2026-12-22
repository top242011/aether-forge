// Test harness: a flat world, a real Rapier world, recording VFX and dummy targets.
import RAPIER from '@dimforge/rapier3d-compat';
import { EventDispatcher, PerspectiveCamera, Scene } from 'three';
import type { GameContext, GameEvents, SpellSpec, VfxApi, Vec3 } from '../config/contracts';
import type { ElementId } from '../config/elements';
import { Dummy } from './dummies';
import { createSpells, type SpellOptions } from './spells';

export const STEP = 1 / 60;
await RAPIER.init();

export function setup(options: SpellOptions = {}) {
  const physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const events = new EventDispatcher<GameEvents>();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.3, 6);
  // Asserted, not annotated, so the harness still compiles when GameContext gains `vfx`.
  const ctx = {
    scene: new Scene(), camera, physics, events,
    world: { heightAt: () => 0, biomeAt: () => 'sunlit_meadow' },
    input: {
      moveX: 0, moveY: 0, jump: false, yaw: 0, pitch: 0, element: 'fire', barrier: false, forgeOpen: false,
    },
    player: {
      position: { x: 0, y: 0, z: 0 }, hp: 100, maxHp: 100, mana: 100, maxMana: 100, level: 1, xp: 0, xpToNext: 100,
      damageMultiplier: 1, barrier: 0,
      modifiers: {
        SPLIT_3: 3, BOUNCE_2: 3, PIERCE_ARMOR: 3, DELAY_NOVA: 3, HOMING_ARC: 3, GRAVITY_VORTEX: 3,
        CHAIN_CATALYST: 3, GIGANTIFY: 3,
      },
    },
    forge: { delivery: 'ARROW', modifiers: [null, null, null] },
    targets: new Set(),
    boss: null,
  } as GameContext;

  const log = {
    damage: [] as GameEvents['damage:dealt'][],
    impacts: [] as GameEvents['terrain:impact'][],
    reactions: [] as GameEvents['reaction:triggered'][],
    casts: [] as GameEvents['spell:cast'][],
    impulses: 0,
    handles: 0,
  };
  events.addEventListener('damage:dealt', (e) => log.damage.push(e));
  events.addEventListener('terrain:impact', (e) => log.impacts.push(e));
  events.addEventListener('reaction:triggered', (e) => log.reactions.push(e));
  events.addEventListener('spell:cast', (e) => log.casts.push(e));
  events.addEventListener('camera:impulse', () => log.impulses++);

  const vfx: VfxApi = {
    attach() {
      log.handles++;
      let held = true;
      return {
        set() {},
        setCharge() {},
        release() {
          if (held) log.handles--;
          held = false;
        },
      };
    },
    burst() {},
  };

  const spells = createSpells(ctx, vfx, options);
  let serial = 0;

  /** A dummy with its torso at (x, y, z) that records what reaches it. */
  function dummy(x: number, z: number, element: ElementId = 'ice', y = 1.3) {
    const target = new Dummy(`t${serial++}`, element, { x, y, z });
    const seen = {
      hits: [] as { amount: number; armor: boolean; partId: string | null; element: ElementId; breakDamage: number }[],
      pulled: 0,
      status: [] as string[],
    };
    target.hp = 1e9;
    const apply = target.applyHit.bind(target);
    target.applyHit = (hit) => {
      seen.hits.push({
        amount: hit.amount, armor: hit.ignoresArmor, partId: hit.partId, element: hit.element,
        breakDamage: hit.breakDamage,
      });
      apply(hit);
    };
    target.applyStatus = (status, seconds) => void seen.status.push(`${status}:${seconds}`);
    target.pull = (_to, strength, dt) => void (seen.pulled += strength * dt);
    ctx.targets.add(target);
    return Object.assign(target, { seen });
  }

  const run = (seconds: number, each?: () => void) => {
    for (let t = 0; t < seconds; t += STEP) {
      each?.();
      spells.update(STEP);
      physics.step();
    }
  };

  const forge = (delivery: SpellSpec['delivery'], ...modifiers: SpellSpec['modifiers'][number][]) => {
    ctx.forge = { delivery, modifiers: [modifiers[0] ?? null, modifiers[1] ?? null, modifiers[2] ?? null] };
  };

  /** Casts straight from the hand towards a world point. */
  const castAt = (point: Vec3, charge = 1) => {
    const from = { x: 0, y: 1.3, z: -0.6 };
    const length = Math.hypot(point.x - from.x, point.y - from.y, point.z - from.z);
    return spells.castPose(ctx.forge.delivery, {
      x: (point.x - from.x) / length, y: (point.y - from.y) / length, z: (point.z - from.z) / length,
    }, charge);
  };

  return { ctx, spells, log, dummy, run, forge, castAt };
}
