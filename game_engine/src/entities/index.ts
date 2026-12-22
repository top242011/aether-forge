import { Vector3 } from 'three';
import type { GameContext, GameEvents, GameSystem } from '../config/contracts';
import { PartDebris, Rings, Shots } from './effects';
import { Loot } from './loot';
import type { Env, Monster } from './Monster';
import { SPECIES, SPECIES_IDS, type SpeciesId } from './MonsterAnatomy';
import { Spawner } from './spawner';

export interface EntitySystem extends GameSystem {
  spawner: Spawner;
  env: Env;
}

/** `?monster=<id>` shows one still monster; `?debugHits=1` lets a left click hit what is under the crosshair. */
export function createEntities(ctx: GameContext, search = typeof location === 'undefined' ? '' : location.search): EntitySystem {
  const env: Env = {
    ctx,
    rings: new Rings(ctx.scene, ctx.world),
    shots: new Shots(ctx.scene),
    debris: new PartDebris(ctx.scene, ctx.physics, ctx.world),
    loot: new Loot(ctx),
  };
  const spawner = new Spawner(env, Math.floor(Math.random() * 1e9));
  const away = { x: 0, y: 0, z: 0 };
  const query = new URLSearchParams(search);
  let time = 0;

  const wanted = query.get('monster') as SpeciesId | null;
  const preview = wanted !== null && SPECIES_IDS.includes(wanted);
  if (preview) {
    const distance = SPECIES[wanted].boss ? 13 : 7;
    const { x, z } = ctx.player.position;
    const monster = spawner.add(wanted, x - Math.sin(ctx.input.yaw) * distance, z - Math.cos(ctx.input.yaw) * distance, 1,
      Number(query.get('monsterSeed') ?? 7) || 7);
    monster.still = true;
    monster.yaw = ctx.input.yaw; // facing the player
    ctx.boss = monster.bossState;
  } else if (wanted !== null) console.warn(`Unknown monster "${wanted}". Choose one of ${SPECIES_IDS.join(', ')}.`);

  const onCast = ({ spell }: GameEvents['spell:cast']) => {
    if (spell.element === 'gravity' || spell.modifiers.includes('GRAVITY_VORTEX')) env.loot.magnetize();
  };
  const onDied = () => {
    for (const m of spawner.monsters) m.loseTarget();
  };
  ctx.events.addEventListener('spell:cast', onCast);
  ctx.events.addEventListener('player:died', onDied);

  const abort = new AbortController();
  if (query.get('debugHits') === '1') {
    const direction = new Vector3();
    addEventListener('mousedown', (e) => {
      if (e.button !== 0 || ctx.input.forgeOpen) return;
      ctx.camera.getWorldDirection(direction);
      let target: Monster | null = null;
      let distance = 60;
      let partId = '';
      for (const m of spawner.monsters) {
        const found = m.raycast(ctx.camera.position, direction, distance, 0.1);
        if (found) [target, distance, partId] = [m, found.distance, found.partId];
      }
      target?.applyHit({
        amount: 25, breakDamage: 15, element: ctx.input.element, partId, ignoresArmor: false,
        impulse: { x: direction.x * 3, y: 1, z: direction.z * 3 },
      });
    }, { signal: abort.signal });
  }

  const nudge = (m: Monster, from: Monster, gap: number, dt: number) => {
    away.x = m.x * 2 - from.x;
    away.z = m.z * 2 - from.z;
    m.pull(away, gap * 4, dt);
  };
  /** Keeps bodies from standing in one another. */
  const separate = (dt: number) => {
    const list = spawner.monsters;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const gap = (a.radius + b.radius) * 0.45 - Math.hypot(a.x - b.x, a.z - b.z);
        if (gap <= 0 || a.still || b.still) continue;
        nudge(a, b, gap, dt);
        nudge(b, a, gap, dt);
      }
    }
  };

  return {
    spawner,
    env,
    update(dt) {
      time += dt;
      env.shots.begin();
      for (const m of spawner.monsters) m.update(dt);
      env.shots.end();
      separate(dt);
      spawner.update(dt, !preview);
      // A boss is announced while it fights, and forgotten once left behind.
      for (const m of spawner.monsters) {
        if (!m.bossState || m.still || !m.alive) continue;
        if (m.state !== 'PATROL') ctx.boss = m.bossState;
        else if (ctx.boss === m.bossState) ctx.boss = null;
      }
      env.rings.update(time);
      env.debris.update(dt);
      env.loot.update(dt);
    },
    dispose() {
      abort.abort();
      ctx.events.removeEventListener('spell:cast', onCast);
      ctx.events.removeEventListener('player:died', onDied);
      spawner.dispose();
      env.rings.dispose();
      env.shots.dispose();
      env.debris.dispose();
      env.loot.dispose();
    },
  };
}
