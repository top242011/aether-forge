import RAPIER from '@dimforge/rapier3d-compat';
import { EventDispatcher, PerspectiveCamera, Scene, Vector3 } from 'three';
import { beforeAll, describe, expect, test } from 'vitest';
import { type GameContext, type GameEvents, MODIFIERS, type SpellHit } from '../config/contracts';
import { MAX_PIECES, MAX_RINGS, Rings } from './effects';
import { rayCapsule } from './raycast';
import { createEntities, type EntitySystem } from './index';
import { grantXp, hurtPlayer, Loot, xpForLevel } from './loot';
import { ATTACK_TIME, BOSS_WINDUP, type Monster, WINDUP } from './Monster';
import { createBlueprint, SPECIES, SPECIES_IDS, type SpeciesId } from './MonsterAnatomy';
import { buildMonster } from './MonsterFactory';
import { DESPAWN_DISTANCE, MAX_ACTIVE, MIN_DISTANCE, SAFE_RADIUS } from './spawner';

beforeAll(() => RAPIER.init());

type Log = { [K in keyof GameEvents]: GameEvents[K][] };

function setup(search = '') {
  const physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const events = new EventDispatcher<GameEvents>();
  const log = {} as Log;
  for (const type of ['player:hit', 'player:died', 'monster:partBroken', 'monster:died', 'loot:collected'] as const) {
    log[type] = [];
    events.addEventListener(type, (e) => (log[type] as unknown[]).push(e));
  }
  const ctx: GameContext = {
    scene: new Scene(), camera: new PerspectiveCamera(), physics, events,
    world: { heightAt: () => 0, biomeAt: () => 'sunlit_meadow' },
    input: { moveX: 0, moveY: 0, jump: false, yaw: 0, pitch: 0, element: 'fire', barrier: false, forgeOpen: false },
    player: {
      position: { x: 0, y: 0, z: 0 }, hp: 100, maxHp: 100, mana: 100, maxMana: 100, level: 1, xp: 0, xpToNext: 100,
      damageMultiplier: 1, barrier: 0, modifiers: Object.fromEntries(MODIFIERS.map((m) => [m, 0])) as GameContext['player']['modifiers'],
    },
    forge: { delivery: 'ARROW', modifiers: [null, null, null] }, targets: new Set(), boss: null,
    vfx: { attach: () => ({ set() {}, setCharge() {}, release() {} }), burst() {} },
  };
  const system = createEntities(ctx, search);
  return { ctx, log, system };
}

/** Runs the given monster alone, without the spawner adding others. */
function run(monster: Monster, seconds: number) {
  for (let t = 0; t < seconds - 1e-9; t += 1 / 60) monster.update(1 / 60);
}

function hunter(system: EntitySystem, species: SpeciesId = 'horned_beast', z = -2) {
  const monster = system.spawner.add(species, 0, z, 1, 5);
  run(monster, 1 / 60); // notices
  return monster;
}

const hit = (over: Partial<SpellHit> = {}): SpellHit => ({
  amount: 10, breakDamage: 0, element: 'fire', partId: null, ignoresArmor: true, impulse: { x: 0, y: 0, z: 0 }, ...over,
});

describe('blueprints', () => {
  test('the same seed gives the same monster', () => {
    for (const id of SPECIES_IDS) {
      expect(createBlueprint(id, 42, 2)).toEqual(createBlueprint(id, 42, 2));
    }
    expect(createBlueprint('crystal_wolf', 1)).not.toEqual(createBlueprint('crystal_wolf', 2));
  });

  test.each(SPECIES_IDS)('%s over 200 seeds: weak point in front, valid sockets, finite, one lopsided feature', (id) => {
    for (let seed = 0; seed < 200; seed++) {
      const blueprint = createBlueprint(id, seed);
      expect(SPECIES[id].elements).toContain(blueprint.element);

      // Lopsided features: single parts on a side socket, grouped by socket.
      const single = blueprint.parts.filter((p) => !p.mirrorX && /_(R|L)$/.test(p.socket));
      expect(new Set(single.map((p) => p.socket.slice(0, -2))).size).toBeLessThanOrEqual(1);

      const rig = buildMonster(blueprint); // throws on a socket that does not exist
      const ids = rig.parts.map((p) => p.id);
      expect(new Set(ids).size).toBe(ids.length);
      rig.mesh.updateMatrixWorld(true);
      for (const attribute of Object.values(rig.mesh.geometry.attributes)) {
        expect(attribute.array.every(Number.isFinite)).toBe(true);
      }
      for (const b of rig.bones) expect(b.bone.matrixWorld.elements.every(Number.isFinite)).toBe(true);
      for (const a of SPECIES[id].attacks) if (a.part) expect(ids).toContain(a.part);

      // Seen from the front (+z), the first thing on the line to a weak point is that weak point.
      const weak = rig.parts.filter((p) => p.spec.isWeakPoint);
      expect(weak.length).toBeGreaterThan(0);
      expect(weak.some((part) => {
        const h = part.hits[0];
        const centre = h.a.clone().add(h.b).multiplyScalar(0.5).applyMatrix4(h.bone.matrixWorld);
        return firstHit(rig, new Vector3(centre.x, centre.y, 40)) === part.id;
      })).toBe(true);
      rig.dispose();
    }
  }, 60_000);

  test('feet stand on the ground', () => {
    for (const id of SPECIES_IDS) {
      const rig = buildMonster(createBlueprint(id, 3));
      rig.mesh.geometry.computeBoundingBox();
      const lowest = rig.mesh.geometry.boundingBox!.min.y;
      if (!SPECIES[id].fly) expect(lowest).toBeGreaterThan(id === 'ice_wraith' ? -0.5 : -0.2);
      if (!SPECIES[id].fly) expect(lowest).toBeLessThan(0.6);
      rig.dispose();
    }
  });
});

function firstHit(rig: ReturnType<typeof buildMonster>, origin: Vector3): string | null {
  let best = Infinity;
  let id: string | null = null;
  const direction = new Vector3(0, 0, -1);
  for (const part of rig.parts) {
    for (const h of part.hits) {
      const a = h.a.clone().applyMatrix4(h.bone.matrixWorld);
      const b = h.b.clone().applyMatrix4(h.bone.matrixWorld);
      const t = rayCapsule(origin, direction, a, b, h.r);
      if (t < best) [best, id] = [t, part.id];
    }
  }
  return id;
}

describe('combat target', () => {
  test('raycast finds moving parts and misses empty air', () => {
    const { ctx, system } = setup();
    const m = system.spawner.add('stone_golem', 0, -10, 1, 5);
    expect(ctx.targets.has(m)).toBe(true);
    const at = m.position;
    const front = m.raycast({ x: at.x, y: at.y, z: at.z + 8 }, { x: Math.sin(0), y: 0, z: -1 }, 20, 0.1)!;
    expect(front.distance).toBeGreaterThan(5);
    expect(front.distance).toBeLessThan(8);
    expect(m.raycast({ x: at.x + 20, y: at.y, z: at.z + 8 }, { x: 0, y: 0, z: -1 }, 20, 0.1)).toBeNull();
    expect(m.raycast({ x: at.x, y: at.y, z: at.z + 8 }, { x: 0, y: 0, z: -1 }, 3, 0.1)).toBeNull();
  });

  test('armour, break bar, knockback and pull', () => {
    const { system } = setup();
    const m = system.spawner.add('stone_golem', 0, -10, 1, 5);
    m.applyHit(hit({ ignoresArmor: false }));
    expect(m.maxHp - m.hp).toBeCloseTo(10 * (1 - SPECIES.stone_golem.armor));
    m.applyHit(hit({ breakDamage: SPECIES.stone_golem.maxBreak }));
    expect(m.state).toBe('STAGGER');
    expect(m.breakValue).toBe(0);

    const light = system.spawner.add('winged_stalker', 5, -10, 1, 5);
    light.applyHit(hit({ impulse: { x: 10, y: 0, z: 0 } }));
    expect(light.state).toBe('STAGGER');
    run(light, 0.3);
    expect(light.x).toBeGreaterThan(5.5);
    const before = light.z;
    light.pull({ x: light.x, y: 0, z: 0 }, 4, 0.5);
    expect(light.z - before).toBeCloseTo(2);
  });

  test('breaking a part takes its children, fires once and removes its attack', () => {
    const { ctx, log, system } = setup();
    const m = system.spawner.add('stone_golem', 0, -10, 1, 5);
    const arm = m.rig.parts.find((p) => p.id === 'arm_R')!;
    expect(arm.children.length).toBeGreaterThan(0);
    for (let i = 0; i < 4; i++) m.applyHit(hit({ partId: 'arm_R', amount: arm.spec.breakHp! / 2 }));
    expect(log['monster:partBroken'].map((e) => e.partId)).toEqual(['arm_R']);
    expect([arm, ...arm.children].every((p) => p.broken)).toBe(true);
    expect(m.usableAttacks().map((a) => a.part)).toEqual(['arm_L']);
    expect(system.env.debris.active).toBe(1);
    // A broken part can no longer be hit.
    m.rig.mesh.updateMatrixWorld(true);
    const h = arm.hits[0];
    const centre = h.a.clone().add(h.b).multiplyScalar(0.5).applyMatrix4(h.bone.matrixWorld);
    expect(m.raycast({ x: centre.x, y: centre.y, z: centre.z + 5 }, { x: 0, y: 0, z: -1 }, 9, 0)?.partId).not.toBe('arm_R');
    expect(ctx.targets.has(m)).toBe(true);
  });

  test('broken legs slow and broken wings ground', () => {
    const { system } = setup();
    const wolf = system.spawner.add('crystal_wolf', 0, -10, 1, 5);
    const speed = wolf.speed;
    wolf.applyHit(hit({ partId: 'leg_f_L', amount: 30 }));
    expect(wolf.speed).toBeLessThan(speed);
    const bird = system.spawner.add('winged_stalker', 5, -10, 1, 5);
    bird.applyHit(hit({ partId: 'wing_L', amount: 30 }));
    expect(bird.grounded).toBe(true);
    bird.still = true;
    run(bird, 2);
    expect(bird.rig.mesh.position.y).toBeLessThan(0.05);
  });

  test('a legless body sags, and a monster inside a prop can walk out', () => {
    const { ctx, system } = setup();
    const m = system.spawner.add('horned_beast', 0, -10, 1, 5);
    m.still = true;
    for (const id of ['leg_f_L', 'leg_f_R']) m.applyHit(hit({ partId: id, amount: 40 }));
    run(m, 2);
    expect(m.rig.mesh.position.y).toBeLessThan(-0.15);

    ctx.physics.createCollider(RAPIER.ColliderDesc.cuboid(2, 3, 2).setTranslation(20, 3, -10));
    ctx.physics.step();
    const stuck = system.spawner.add('crystal_wolf', 20, -10, 1, 5);
    stuck.pull({ x: 30, y: 0, z: -10 }, 5, 1);
    expect(stuck.x).toBeCloseTo(25);
  });

  test('dies once, drops loot and leaves the target set', () => {
    const { ctx, log, system } = setup();
    const m = system.spawner.add('antlered_guardian', 0, -10, 1, 5);
    m.applyHit(hit({ amount: 1e6 }));
    m.applyHit(hit({ amount: 1e6 }));
    expect(log['monster:died']).toHaveLength(1);
    expect(ctx.targets.has(m)).toBe(false);
    expect(m.raycast({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, 30, 1)).toBeNull();
    expect(system.env.loot.items.filter((i) => i.live)).toHaveLength(1);
    run(m, 1);
    expect(m.gone).toBe(true);
  });
});

describe('ai', () => {
  test('patrol, aggro, telegraph, attack and back', () => {
    const { ctx, log, system } = setup();
    const far = system.spawner.add('horned_beast', 0, -40, 1, 5);
    run(far, 1);
    expect(far.state).toBe('PATROL');

    const m = hunter(system, 'horned_beast', -12);
    expect(m.state).toBe('AGGRO');
    const seen = new Set([m.state]);
    for (let i = 0; i < 600 && log['player:hit'].length === 0; i++) {
      m.update(1 / 60);
      seen.add(m.state);
    }
    expect([...seen]).toEqual(['AGGRO', 'TELEGRAPH', 'ATTACK']);
    expect(ctx.player.hp).toBeLessThan(100);
    run(m, ATTACK_TIME);
    expect(m.state).toBe('AGGRO');
    expect(system.env.rings.active).toBe(0);
  });

  test('the target is lost beyond 30 units', () => {
    const { ctx, system } = setup();
    const m = hunter(system, 'horned_beast', -10);
    ctx.player.position.z = 40;
    run(m, 0.1);
    expect(m.state).toBe('PATROL');
  });

  test('the telegraph lasts 0.8 s (boss 1.2 s) and moving out of the ring avoids the hit', () => {
    for (const [species, windup] of [['horned_beast', WINDUP], ['golem_colossus', BOSS_WINDUP]] as const) {
      const { ctx, log, system } = setup();
      const m = hunter(system, species, -3);
      while (m.state === 'AGGRO') m.update(1 / 60);
      expect(m.state).toBe('TELEGRAPH');
      expect(system.env.rings.active).toBe(1);
      const area = { ...m.area };
      run(m, windup - 0.05);
      expect(m.state).toBe('TELEGRAPH');
      ctx.player.position.x = area.x + area.radius + 0.1;
      run(m, 0.1);
      expect(m.state).toBe('ATTACK');
      expect(m.area).toEqual(area);
      run(m, ATTACK_TIME);
      expect(log['player:hit']).toHaveLength(0);
    }
  });

  test('frozen holds the telegraph, then it continues', () => {
    const { system } = setup();
    const m = hunter(system);
    while (m.state === 'AGGRO') m.update(1 / 60);
    m.applyStatus('frozen', 2);
    run(m, 1.9);
    expect(m.state).toBe('TELEGRAPH');
    expect(system.env.rings.active).toBe(1);
    run(m, 1.2);
    expect(m.state).not.toBe('TELEGRAPH');
  });

  test('a status of zero seconds ends it early', () => {
    const m = hunter(setup().system);
    m.applyStatus('frozen', 2);
    m.applyStatus('frozen', 0);
    expect(m.status.frozen).toBe(0);
  });

  test('stagger ends after 1.5 s and cancels the attack', () => {
    const { log, system } = setup();
    const m = hunter(system);
    while (m.state === 'AGGRO') m.update(1 / 60);
    m.applyHit(hit({ breakDamage: 999 }));
    expect(m.state).toBe('STAGGER');
    expect(system.env.rings.active).toBe(0);
    run(m, 1.45);
    expect(m.state).toBe('STAGGER');
    run(m, 0.1);
    expect(m.state).toBe('AGGRO');
    expect(log['player:hit']).toHaveLength(0);
  });

  test('death during an attack deals no damage and clears the ring', () => {
    const { log, system } = setup();
    const m = hunter(system, 'winged_stalker', -8);
    while (m.state !== 'ATTACK') m.update(1 / 60);
    m.applyHit(hit({ amount: 1e6 }));
    expect(m.state).toBe('DEAD');
    run(m, 2);
    expect(log['player:hit']).toHaveLength(0);
    expect(system.env.rings.active).toBe(0);
  });

  test('blinded loses the target and lifted drops the attack', () => {
    const { system } = setup();
    const m = hunter(system);
    while (m.state === 'AGGRO') m.update(1 / 60);
    m.applyStatus('lifted', 1);
    expect(m.state).toBe('AGGRO');
    m.applyStatus('blinded', 1);
    expect(m.state).toBe('PATROL');
    run(m, 0.5);
    expect(m.state).toBe('PATROL');
  });

  test('does not walk into solid props', () => {
    const { ctx, system } = setup();
    ctx.physics.createCollider(RAPIER.ColliderDesc.cuboid(2, 3, 0.5).setTranslation(0, 3, -6));
    ctx.physics.step();
    const m = system.spawner.add('horned_beast', 0, -10, 1, 5);
    m.applyHit(hit({ amount: 1 })); // wakes it
    for (let i = 0; i < 600; i++) {
      m.update(1 / 60);
      expect(Math.abs(m.x) < 2 && Math.abs(m.z + 6) < 0.5).toBe(false);
    }
  });
});

describe('player damage and progression', () => {
  test('the barrier only covers the front', () => {
    const { ctx, log } = setup();
    ctx.player.barrier = 30;
    hurtPlayer(ctx, 10, 'fire', 0, -5); // yaw 0 looks towards -z
    expect([ctx.player.barrier, ctx.player.hp]).toEqual([20, 100]);
    hurtPlayer(ctx, 10, 'fire', 0, 5);
    expect([ctx.player.barrier, ctx.player.hp]).toEqual([20, 90]);
    hurtPlayer(ctx, 25, 'fire', 0, -5);
    expect([ctx.player.barrier, ctx.player.hp]).toEqual([0, 85]);
    expect(log['player:hit']).toHaveLength(3);
  });

  test('death is announced once, then hp and mana return', () => {
    const { ctx, log } = setup();
    ctx.player.mana = 3;
    hurtPlayer(ctx, 500, 'ice', 0, 5);
    expect(log['player:died']).toHaveLength(1);
    expect([ctx.player.hp, ctx.player.mana]).toEqual([100, 100]);
  });

  test('several levels at once', () => {
    const { ctx } = setup();
    grantXp(ctx.player, 100 + xpForLevel(2) + xpForLevel(3) + 7);
    expect(ctx.player).toMatchObject({ level: 4, xp: 7, maxHp: 130, maxMana: 115, xpToNext: xpForLevel(4) });
    expect(ctx.player.damageMultiplier).toBeCloseTo(1.12);
  });

  test('orbs are pulled in from 5 units, or from anywhere by gravity', () => {
    const { ctx, log } = setup();
    const loot = new Loot(ctx, () => 0.99);
    loot.drop({ x: 0, y: 1, z: -20 }, 1, false, 0);
    for (let i = 0; i < 120; i++) loot.update(1 / 60);
    expect(log['loot:collected']).toHaveLength(0);
    loot.magnetize();
    for (let i = 0; i < 300; i++) loot.update(1 / 60);
    expect(ctx.player.xp).toBe(30);
    loot.dispose();
  });

  test('broken parts raise the modifier chance and a collected modifier is owned', () => {
    const { ctx } = setup();
    const unlucky = new Loot(ctx, () => 0.1);
    unlucky.drop({ x: 0, y: 1, z: 0 }, 1, false, 0);
    expect(unlucky.items.some((i) => i.live)).toBe(false);
    unlucky.drop({ x: 0, y: 1, z: 0 }, 1, false, 1);
    for (let i = 0; i < 300; i++) unlucky.update(1 / 60);
    expect(Object.values(ctx.player.modifiers).reduce((a, b) => a + b)).toBe(1);
  });
});

describe('telegraph ring', () => {
  test('its outer edge is the damage radius and it follows the ground', () => {
    const rings = new Rings(new Scene(), { heightAt: (x) => x * 0.5, biomeAt: () => 'sunlit_meadow' });
    rings.show(4, -3, 2.5);
    const p = rings.mesh.geometry.getAttribute('position');
    let outer = 0;
    for (let i = 0; i < p.count; i++) {
      if (p.getX(i) === 0 && p.getZ(i) === 0) continue; // unused slots
      outer = Math.max(outer, Math.hypot(p.getX(i) - 4, p.getZ(i) + 3));
      expect(p.getY(i) - p.getX(i) * 0.5).toBeGreaterThan(0);
      expect(p.getY(i) - p.getX(i) * 0.5).toBeLessThan(0.6);
    }
    expect(outer).toBeCloseTo(2.5, 4);
    for (let i = 1; i < MAX_RINGS; i++) expect(rings.show(0, 0, 1)).toBeGreaterThan(0);
    expect(rings.show(0, 0, 1)).toBe(-1);
  });
});

describe('spawner', () => {
  test('at most 15, never near the player or the start, and nothing left behind', () => {
    const { ctx, system } = setup();
    const bodies = ctx.physics.bodies.len();
    for (let i = 0; i < 100; i++) {
      system.spawner.update(0.5);
      ctx.physics.step();
    }
    expect(system.spawner.monsters.length).toBeLessThanOrEqual(MAX_ACTIVE);
    for (const m of system.spawner.monsters) {
      expect(Math.hypot(m.x, m.z)).toBeGreaterThanOrEqual(SAFE_RADIUS);
    }
    ctx.player.position.x = 500;
    for (let i = 0; i < 100; i++) system.spawner.update(0.5);
    expect(system.spawner.monsters).toHaveLength(MAX_ACTIVE);
    for (const m of system.spawner.monsters) {
      const d = Math.hypot(m.x - 500, m.z);
      expect(d).toBeGreaterThanOrEqual(MIN_DISTANCE);
      expect(d).toBeLessThanOrEqual(DESPAWN_DISTANCE);
    }
    expect(ctx.targets.size).toBe(MAX_ACTIVE);
    for (const m of [...system.spawner.monsters]) m.applyHit(hit({ partId: 'leg_f_L', amount: 200 }));
    expect(system.env.debris.active).toBeLessThanOrEqual(MAX_PIECES);
    system.dispose();
    expect(ctx.targets.size).toBe(0);
    expect(ctx.physics.bodies.len()).toBe(bodies);
    expect(ctx.scene.children).toHaveLength(0);
  });

  test('a boss appears far from the start, is announced while fighting and forgotten when left', () => {
    const { ctx, system } = setup();
    ctx.player.position.x = 200;
    for (let i = 0; i < 400; i++) system.spawner.update(0.5);
    // It takes a slot of the 15, and there is only one at a time.
    expect(system.spawner.monsters.filter((m) => m.blueprint.isBoss)).toHaveLength(1);
    expect(system.spawner.monsters.length).toBeLessThanOrEqual(MAX_ACTIVE);
    for (const m of [...system.spawner.monsters]) m.dispose();
    system.spawner.monsters.length = 0;
    system.spawner.add('antlered_guardian', 200, -8, 1, 5);
    system.update(1 / 60);
    system.update(1 / 60);
    expect(ctx.boss?.name).toBe('Antlered Guardian');
    ctx.player.position.z = 40;
    system.update(1 / 60);
    expect(ctx.boss).toBeNull();
  });

  test('?monster= shows one still monster and spawns nothing else', () => {
    const { ctx, system } = setup('?monster=frost_drake');
    for (let i = 0; i < 300; i++) system.update(1 / 60);
    expect(system.spawner.monsters).toHaveLength(1);
    expect(system.spawner.monsters[0].state).toBe('PATROL');
    expect(ctx.boss?.name).toBe('Frost Drake');
    system.spawner.monsters[0].applyHit(hit({ amount: 1e6 }));
    for (let i = 0; i < 90; i++) system.update(1 / 60);
    expect(system.spawner.monsters).toHaveLength(0);
    expect(ctx.boss).toBeNull();
  });
});
