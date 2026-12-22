// Swept collision against terrain and solid props. Targets are swept through CombatTarget.raycast.
import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import type { GameContext, Vec3 } from '../config/contracts';

/** Query groups that ignore debris, as in world/player.ts. */
const SOLID_ONLY = (0xffff << 16) | 0xfffd;
const TERRAIN_STEP = 0.4;

export function createSweep(ctx: GameContext) {
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  // Skips debris (dynamic) and the player's kinematic body.
  const flags = RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC;

  const below = (o: Vec3, d: Vec3, t: number) => o.y + d.y * t <= ctx.world.heightAt(o.x + d.x * t, o.z + d.z * t);

  /**
   * Distance along the unit `direction` to the first terrain or prop surface, or Infinity.
   * The surface normal is written to `normal`.
   */
  return function sweep(origin: Vec3, direction: Vec3, length: number, normal: Vector3): number {
    let best = Infinity;
    ray.origin.x = origin.x; ray.origin.y = origin.y; ray.origin.z = origin.z;
    ray.dir.x = direction.x; ray.dir.y = direction.y; ray.dir.z = direction.z;
    const solid = ctx.physics.castRayAndGetNormal(ray, length, true, flags, SOLID_ONLY);
    if (solid) {
      best = solid.timeOfImpact;
      normal.copy(solid.normal);
    }

    const end = Math.min(length, best);
    let clear = 0;
    while (clear < end) {
      let t = Math.min(end, clear + TERRAIN_STEP);
      if (!below(origin, direction, t)) {
        clear = t;
        continue;
      }
      for (let i = 0; i < 6; i++) {
        const middle = (clear + t) / 2;
        if (below(origin, direction, middle)) t = middle;
        else clear = middle;
      }
      const x = origin.x + direction.x * t;
      const z = origin.z + direction.z * t;
      const h = ctx.world.heightAt;
      normal.set(
        h.call(ctx.world, x - 0.3, z) - h.call(ctx.world, x + 0.3, z), 0.6,
        h.call(ctx.world, x, z - 0.3) - h.call(ctx.world, x, z + 0.3),
      ).normalize();
      return clear;
    }
    return best;
  };
}
