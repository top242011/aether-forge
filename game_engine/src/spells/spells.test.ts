import RAPIER from '@dimforge/rapier3d-compat';
import { expect, test } from 'vitest';
import { DELIVERIES, MODIFIERS, type DeliveryId, type ModifierId } from '../config/contracts';
import { setup, STEP } from './harness';
import { MAX_BLASTS, MAX_FLASHES, MAX_MINES, MAX_PROJECTILES } from './spells';
import { build, DELIVERY, matchup } from './tables';

/** Everything gameplay can see from one cast, in a fixed little scene. Visuals are left out. */
function outcome(delivery: DeliveryId, modifier: ModifierId | null, shot: 'target' | 'ground') {
  const world = setup();
  const { ctx, spells, dummy, forge, castAt, run, log } = world;
  forge(delivery, modifier);
  const targets = [
    dummy(0, -10, 'ice'), // ahead
    dummy(0, -15, 'ice'), // behind it
    dummy(4, -9, 'ice'), // to the side
    dummy(-2.5, -1, 'ice'), // beside the caster
    dummy(1.6, -1.8, 'ice'), // just in front of the caster, off the line of fire
  ];
  if (delivery === 'BARRIER') {
    ctx.input.barrier = true;
    run(0.1);
    let blocks = 0;
    run(1.5, () => {
      if (blocks++ % 25 === 24) ctx.player.barrier -= 8;
    });
  }
  const peak = ctx.player.barrier;
  if (delivery === 'BARRIER') ctx.input.barrier = false;
  else castAt(shot === 'target' ? targets[0].position : { x: 1.5, y: 0, z: -12 });
  if (delivery === 'MINE') {
    run(0.6);
    targets.push(dummy(shot === 'target' ? 0 : 1.5, shot === 'target' ? -10 : -12, 'ice'));
  }
  run(5);
  spells.dispose();
  const round = (n: number) => Math.round(n * 100) / 100;
  return JSON.stringify({
    peak: round(peak),
    hits: targets.map((t) => t.seen.hits.map((h) => [round(h.amount), h.armor, round(h.breakDamage)])),
    pulled: targets.map((t) => round(t.seen.pulled)),
    craters: log.impacts.map((i) => [round(i.position.x), round(i.position.z), round(i.radius)]),
  });
}

test.each(DELIVERIES)('every modifier changes what %s does', (delivery) => {
  const plain = outcome(delivery, null, 'target') + outcome(delivery, null, 'ground');
  for (const modifier of MODIFIERS) {
    const modified = outcome(delivery, modifier, 'target') + outcome(delivery, modifier, 'ground');
    expect.soft(modified, `${delivery} + ${modifier}`).not.toBe(plain);
  }
});

test('damage follows base x charge x modifiers x matchup x weak point x player', () => {
  const { ctx, forge, dummy, castAt, run, log } = setup();
  ctx.player.damageMultiplier = 1.5;
  forge('BEAM', 'GIGANTIFY');
  const target = dummy(0, -10, 'wind');
  castAt({ x: 0, y: 2.5, z: -10 }, 0.5); // the head
  run(0.1);
  expect(target.seen.hits[0].partId).toBe('head');
  expect(log.damage[0].amount).toBeCloseTo(DELIVERY.BEAM.damage * 0.75 * 1.3 * matchup('fire', 'wind') * 2 * 1.5);
  expect(log.damage[0].isCrit).toBe(true);
});

test.each(['ARROW', 'LANCE', 'ORB'] as const)('%s never tunnels through a thin target or wall', (delivery) => {
  for (const z of [-7, -7.31, -23.9, -41.2]) {
    const { forge, dummy, castAt, run, ctx } = setup();
    forge(delivery);
    const thin = dummy(0, z);
    // A paper-thin plate: only a sweep that crosses it can report it.
    thin.raycast = (origin, direction, max) => {
      const distance = (z - origin.z) / direction.z;
      if (!(distance >= 0 && distance <= max)) return null;
      return { partId: 'plate', position: thin.position, distance, isWeakPoint: false };
    };
    castAt(thin.position);
    run(3);
    expect(thin.seen.hits.length, `target at ${z}`).toBeGreaterThan(0);
    ctx.physics.free();
  }
});

test('the fastest arrow stops at a paper-thin wall', () => {
  const { ctx, forge, dummy, castAt, run } = setup();
  ctx.physics.createCollider(RAPIER.ColliderDesc.cuboid(3, 3, 0.01).setTranslation(0, 1.3, -10));
  run(STEP);
  forge('ARROW');
  const hidden = dummy(0, -14);
  castAt(hidden.position);
  run(2);
  expect(hidden.seen.hits).toHaveLength(0);
});

test('debris and kinematic bodies do not stop spells', () => {
  const { ctx, forge, dummy, castAt, run } = setup();
  for (const [body, z] of [[RAPIER.RigidBodyDesc.kinematicPositionBased(), -3], [RAPIER.RigidBodyDesc.dynamic(), -5]] as const) {
    const made = ctx.physics.createRigidBody(body.setTranslation(0, 1.3, z).setGravityScale(0));
    ctx.physics.createCollider(RAPIER.ColliderDesc.ball(0.4), made);
  }
  run(STEP);
  forge('ARROW');
  const target = dummy(0, -10);
  castAt(target.position);
  run(1);
  expect(target.seen.hits).toHaveLength(1);
});

test('a fast projectile cannot pass through terrain', () => {
  const { ctx, forge, castAt, run, log, spells } = setup();
  forge('ARROW');
  ctx.world.heightAt = (_x, z) => (z < -10 && z > -10.5 ? 5 : 0); // a half-unit ridge
  castAt({ x: 0, y: 1.3, z: -40 });
  run(1);
  expect(spells.counts.projectiles).toBe(0);
  expect(log.impacts[0].position.z).toBeGreaterThan(-10.6);
});

test('mana limits casting and grows with modifiers', () => {
  const { ctx, forge, castAt, run, log } = setup();
  forge('SHATTER', 'SPLIT_3', 'SPLIT_3', 'SPLIT_3');
  const cost = build({ element: 'fire', ...ctx.forge }).manaCost;
  expect(castAt({ x: 0, y: 0, z: -10 })).toBe(true);
  expect(ctx.player.mana).toBe(100 - cost);
  expect(castAt({ x: 0, y: 0, z: -10 })).toBe(false);
  expect(log.casts).toHaveLength(1);
  run(3);
  expect(ctx.player.mana).toBeGreaterThan(100 - cost);
  expect(ctx.player.mana).toBeLessThanOrEqual(100);
});

test('testFire is free', () => {
  const { ctx, spells, log } = setup();
  ctx.player.mana = 0;
  spells.testFire();
  expect(log.casts).toHaveLength(1);
  expect(ctx.player.mana).toBe(0);
});

test('tapping the barrier never refreshes it for free', () => {
  const { ctx, run } = setup();
  ctx.input.barrier = true;
  run(STEP);
  const full = ctx.player.barrier;
  ctx.player.barrier -= 25;
  run(STEP);
  const mana = ctx.player.mana;
  ctx.input.barrier = false;
  run(STEP);
  expect(ctx.player.barrier).toBe(0);
  ctx.input.barrier = true;
  run(STEP);
  expect(ctx.player.barrier).toBeLessThan(full - 24);
  expect(ctx.player.mana).toBeLessThan(mana - 9);
});

test('a broken barrier needs a release and a pause; an empty mana pool drops it', () => {
  const { ctx, run } = setup();
  ctx.input.barrier = true;
  run(STEP);
  ctx.player.barrier = 0;
  run(5);
  expect(ctx.player.barrier).toBe(0); // still held: stays down
  ctx.input.barrier = false;
  run(STEP);
  ctx.input.barrier = true;
  run(STEP);
  expect(ctx.player.barrier).toBeGreaterThan(0);
  run(11.4);
  expect(ctx.player.mana).toBeLessThan(10);
  expect(ctx.player.barrier).toBe(0);
});

test('pools stay bounded under spam and everything is released', () => {
  const { ctx, spells, forge, castAt, run, log, dummy } = setup();
  const target = dummy(0, -12);
  for (const delivery of DELIVERIES) {
    forge(delivery, 'SPLIT_3', 'SPLIT_3', delivery === 'MINE' ? 'SPLIT_3' : 'BOUNCE_2');
    for (let i = 0; i < 40; i++) {
      ctx.player.mana = 100;
      castAt(delivery === 'MINE' ? { x: 8, y: 0, z: -8 } : target.position);
      run(STEP);
      const c = spells.counts;
      expect(c.projectiles).toBeLessThanOrEqual(MAX_PROJECTILES);
      expect(c.blasts).toBeLessThanOrEqual(MAX_BLASTS);
      expect(c.mines).toBeLessThanOrEqual(MAX_MINES);
      expect(c.flashes).toBeLessThanOrEqual(MAX_FLASHES);
    }
  }
  run(25);
  expect(spells.counts).toEqual({ projectiles: 0, blasts: 0, mines: 0, flashes: 0, effects: 0 });
  expect(log.handles).toBe(0);
});

test('one cast digs at most a few craters', () => {
  const { forge, castAt, run, log } = setup();
  forge('RAIN', 'SPLIT_3', 'SPLIT_3', 'BOUNCE_2');
  castAt({ x: 0, y: 0, z: -12 });
  run(5);
  expect(log.impacts.length).toBeGreaterThan(0);
  expect(log.impacts.length).toBeLessThanOrEqual(4);
  expect(Math.max(...log.impacts.map((i) => i.radius))).toBeLessThan(1.5);
});

test('the barrier digs no crater', () => {
  const { ctx, forge, run, log } = setup();
  forge('BARRIER', 'DELAY_NOVA', 'GIGANTIFY');
  ctx.input.barrier = true;
  run(1);
  ctx.input.barrier = false;
  run(2);
  expect(log.impacts).toHaveLength(0);
});

test.each(['CHAIN_CATALYST', 'GRAVITY_VORTEX'] as const)('targets may vanish during %s', (modifier) => {
  for (const delivery of DELIVERIES) {
    const { ctx, forge, dummy, castAt, run, spells } = setup();
    const crowd = [0, 1, 2, 3, 4].map((i) => dummy(i - 2, -9));
    for (const t of crowd) {
      t.applyHit = () => {
        // The first hit removes the whole crowd.
        for (const other of crowd) {
          other.alive = false;
          ctx.targets.delete(other);
        }
      };
    }
    forge(delivery, modifier);
    castAt(crowd[2].position);
    expect(() => run(3)).not.toThrow();
    spells.dispose();
  }
});

test('spells never hit the caster', () => {
  const { ctx, forge, castAt, run } = setup();
  forge('NOVA', 'DELAY_NOVA', 'GIGANTIFY');
  castAt({ x: 0, y: 0, z: -5 });
  run(2);
  expect(ctx.player.hp).toBe(100);
});

test('a volley of SPLIT_3 cubed stays at 27 projectiles', () => {
  for (const delivery of ['ARROW', 'RAIN'] as const) {
    const { spells, forge, castAt, run } = setup();
    forge(delivery, 'SPLIT_3', 'SPLIT_3', 'SPLIT_3');
    castAt({ x: 0, y: 1.3, z: -20 });
    run(STEP);
    expect(spells.counts.projectiles).toBeGreaterThan(0);
    expect(spells.counts.projectiles).toBeLessThanOrEqual(27);
  }
});

test('knots woven by hand replace the forged modifiers, and none keeps them', () => {
  const { ctx, spells, forge } = setup();
  forge('ARROW', 'GIGANTIFY');
  const cast: unknown[] = [];
  ctx.events.addEventListener('spell:cast', ({ spell }) => cast.push(spell.modifiers));
  const ahead = { x: 0, y: 0, z: -1 };
  spells.castPose('ORB', ahead, 1, ['SPLIT_3', 'HOMING_ARC']);
  spells.castPose('ORB', ahead, 1, []);
  expect(cast).toEqual([['SPLIT_3', 'HOMING_ARC', null], ['GIGANTIFY', null, null]]);
});
