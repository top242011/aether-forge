import { createNoise2D, type NoiseFunction2D } from 'simplex-noise';
import { BIOMES, WORLD, type BiomeId, type WorldQuery } from '../config/contracts';
import { chunkCoord, chunkId, type Crater, type DestructionDeltaStore } from './delta';
import { hashSeed, rng, smoothstep } from './noise';

export const CELL = WORLD.chunkSize / WORLD.chunkSegments;
export const MAX_CRATER_DEPTH = 6;

const SURROUNDINGS = [[0, 0], [28, 0], [-28, 0], [0, 28], [0, -28], [0, -56]];

export interface BiomeWeights { meadow: number; ruins: number; frost: number }

export function craterDepth(x: number, z: number, craters: readonly Crater[] | undefined): number {
  if (!craters) return 0;
  let depth = 0;
  for (const c of craters) {
    const q = ((x - c.x) ** 2 + (z - c.z) ** 2) / (c.radius * c.radius);
    if (q < 1) depth += c.depth * (1 - q) * (1 - q);
  }
  return Math.min(depth, MAX_CRATER_DEPTH);
}

export class Terrain implements WorldQuery {
  readonly seed: number;
  readonly deltas: DestructionDeltaStore;
  private hills: NoiseFunction2D;
  private temperature: NoiseFunction2D;
  private moisture: NoiseFunction2D;
  readonly patch: NoiseFunction2D;
  private scratch: BiomeWeights = { meadow: 0, ruins: 0, frost: 0 };

  constructor(seed: number, deltas: DestructionDeltaStore) {
    this.seed = seed;
    this.deltas = deltas;
    const field = (i: number) => createNoise2D(rng(hashSeed(seed, i, 0)));
    this.hills = field(1);
    this.temperature = field(2);
    this.moisture = field(3);
    this.patch = field(4);
  }

  /** Blend weights over a 0.1-wide band around the thresholds in BIOME_MONSTERS.md. */
  weights(x: number, z: number, out: BiomeWeights): BiomeWeights {
    const t = 0.5 + 0.6 * this.temperature(x / 260, z / 260);
    const m = 0.5 + 0.6 * this.moisture(x / 230, z / 230);
    out.frost = 1 - smoothstep(0.3, 0.4, t);
    out.ruins = (1 - out.frost) * (1 - smoothstep(0.4, 0.5, m));
    out.meadow = 1 - out.frost - out.ruins;
    return out;
  }

  biomeAt(x: number, z: number): BiomeId {
    const w = this.weights(x, z, this.scratch);
    if (w.frost >= w.meadow && w.frost >= w.ruins) return BIOMES[2];
    return w.ruins > w.meadow ? BIOMES[1] : BIOMES[0];
  }

  /** Height generated from the seed alone, before destruction. */
  baseHeight(x: number, z: number): number {
    const w = this.weights(x, z, this.scratch);
    const rugged = 1 + 0.7 * w.frost - 0.35 * w.ruins;
    const h = this.hills;
    return rugged * (h(x / 90, z / 90) * 3.6 + h(x / 34, z / 34) * 1.1) + h(x / 11, z / 11) * 0.18;
  }

  /** Surface height, interpolated exactly like the mesh and the heightfield collider triangles. */
  heightAt(x: number, z: number): number {
    const x0 = Math.floor(x / CELL) * CELL;
    const z0 = Math.floor(z / CELL) * CELL;
    const u = (x - x0) / CELL;
    const v = (z - z0) / CELL;
    const craters = this.deltas.get(chunkId(chunkCoord(x), chunkCoord(z)))?.craters;
    const at = (px: number, pz: number) => this.baseHeight(px, pz) - craterDepth(px, pz, craters);
    const h10 = at(x0 + CELL, z0);
    const h01 = at(x0, z0 + CELL);
    // Each cell is split along the diagonal from (x1, z0) to (x0, z1).
    if (u + v <= 1) {
      const h00 = at(x0, z0);
      return h00 + (h10 - h00) * u + (h01 - h00) * v;
    }
    const h11 = at(x0 + CELL, z0 + CELL);
    return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  }

  /** Nearest pure-meadow point to the origin: the player always spawns in a meadow. */
  findSpawn(): { x: number; z: number } {
    for (let r = 0; r < 3000; r += 12) {
      const steps = Math.max(1, Math.round(r / 4));
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const x = Math.round(Math.cos(a) * r) + 0.25;
        const z = Math.round(Math.sin(a) * r) + 0.25;
        // Meadow all around, so the first view is not a biome border.
        if (SURROUNDINGS.every(([dx, dz]) => this.weights(x + dx, z + dz, this.scratch).meadow > 0.99)) return { x, z };
      }
    }
    return { x: 0.25, z: 0.25 };
  }
}
