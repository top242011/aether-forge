import { Color, Quaternion, Vector3 } from 'three';
import type { GameContext, GameEvents, GameSystem } from '../config/contracts';
import { ChunkManager } from './ChunkManager';
import { Debris } from './debris';
import { createSky } from './sky';
import type { Terrain } from './terrain';

const DIRT = new Color('#B08D6A');

export interface WorldSystem extends GameSystem {
  chunks: ChunkManager;
  debris: Debris;
  /** Streaming, sky and snow follow this point. */
  focus: Vector3;
  /** Interpolation factor between the last two physics steps. */
  alpha: number;
}

export function createWorldSystem(ctx: GameContext, terrain: Terrain, spawn: { x: number; z: number }): WorldSystem {
  const chunks = new ChunkManager(ctx.scene, ctx.physics, terrain, spawn);
  const debris = new Debris(ctx.scene, ctx.physics, terrain);
  const sky = createSky(ctx.scene);
  const weights = { meadow: 0, ruins: 0, frost: 0 };
  const velocity = new Vector3();
  const at = new Vector3();
  const scale = new Vector3();
  const rotation = new Quaternion();

  const onImpact = ({ position, radius, depth }: GameEvents['terrain:impact']) => {
    const destroyed = chunks.impact(position.x, position.z, radius, depth);
    const fling = (from: Vector3) => {
      velocity.set(from.x - position.x, 0, from.z - position.z).normalize().multiplyScalar(2 + Math.random() * 4);
      velocity.y = 3 + Math.random() * 5;
      return velocity;
    };
    const ground = ctx.world.heightAt(position.x, position.z);
    for (let i = 0; i < 14; i++) {
      at.set(position.x + (Math.random() - 0.5) * radius, ground + 0.8 + Math.random(), position.z + (Math.random() - 0.5) * radius);
      const s = 0.15 + Math.random() * 0.3;
      debris.spawn('rock', at, rotation.identity(), scale.set(s, s, s), DIRT, fling(at));
    }
    for (const prop of destroyed) {
      for (const part of prop.parts) {
        debris.spawn(part.kind, part.position, part.quaternion, part.scale, part.color, fling(part.position));
      }
    }
  };
  ctx.events.addEventListener('terrain:impact', onImpact);

  const system: WorldSystem = {
    chunks,
    debris,
    focus: new Vector3(spawn.x, ctx.world.heightAt(spawn.x, spawn.z), spawn.z),
    alpha: 1,
    update(dt) {
      chunks.update(system.focus.x, system.focus.z);
      debris.render(system.alpha);
      terrain.weights(system.focus.x, system.focus.z, weights);
      sky.update(dt, system.focus, ctx.camera.position, weights.frost);
    },
    dispose() {
      ctx.events.removeEventListener('terrain:impact', onImpact);
      chunks.dispose();
      debris.dispose();
      sky.dispose();
    },
  };
  return system;
}
