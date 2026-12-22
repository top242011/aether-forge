import { Color, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { WORLD } from '../config/contracts';
import { hashSeed, rng } from './noise';
import type { BiomeWeights, Terrain } from './terrain';

export const PART_KINDS = ['block', 'drum', 'trunk', 'foliage', 'rock', 'crystal'] as const;
export type PartKind = (typeof PART_KINDS)[number];

export interface Part {
  kind: PartKind;
  matrix: Matrix4;
  position: Vector3;
  quaternion: Quaternion;
  scale: Vector3;
  color: Color;
  solid: boolean;
}

export interface Prop {
  index: number;
  x: number;
  y: number;
  z: number;
  /** Ground radius: an impact closer than this destroys the prop, so none is left floating. */
  footprint: number;
  parts: Part[];
}

export const MAX_FOOTPRINT = 3;
const CELLS = 4; // prop grid per chunk side

type Rand = () => number;
type Add = (
  kind: PartKind, x: number, y: number, z: number, sx: number, sy: number, sz: number,
  color: string, solid?: boolean, rx?: number, ry?: number, rz?: number,
) => void;

const pick = (rand: Rand, list: readonly string[]) => list[Math.floor(rand() * list.length)];
const STONE = ['#D9CBB0', '#CDBFA6', '#E3D6BC', '#BFB49E'];
const MOSS = ['#BCC596', '#C4C9A2'];

function tree(rand: Rand, add: Add) {
  const h = 2.6 + rand() * 1.6;
  add('trunk', 0, h / 2, 0, 0.7, h, 0.7, '#8A6248', true);
  const leaves = rand() < 0.12 ? ['#F2B8C6', '#F7CDD6'] : ['#6FB56A', '#86C873', '#5AA66E'];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + rand();
    add('trunk', Math.cos(a) * 0.6, h * 0.86, Math.sin(a) * 0.6, 0.24, 1.6, 0.24, '#8A6248', false,
      Math.sin(a) * 0.85, 0, -Math.cos(a) * 0.85);
    const s = 2 + rand();
    add('foliage', Math.cos(a) * 1.3, h + 0.35 + rand() * 0.5, Math.sin(a) * 1.3, s, s * 0.8, s,
      pick(rand, leaves), false, rand(), rand() * 6, 0);
  }
  add('foliage', 0, h + 1.3, 0, 3, 2.3, 3, pick(rand, leaves), false, 0, rand() * 6, 0);
}

function rock(rand: Rand, add: Add, colors: readonly string[]) {
  const s = 0.8 + rand() * 1.1;
  add('rock', 0, s * 0.22, 0, s * 1.3, s * 0.85, s, pick(rand, colors), true, 0, rand() * 6, 0);
  add('rock', s * 0.65, s * 0.08, s * 0.25, s * 0.55, s * 0.45, s * 0.5, pick(rand, colors), false, 0, rand() * 6, 0);
}

function pillar(rand: Rand, add: Add) {
  const drums = 2 + Math.floor(rand() * 5);
  add('block', 0, 0.2, 0, 1.6, 0.5, 1.6, pick(rand, STONE), true);
  for (let i = 0; i < drums; i++) {
    add('drum', 0, 0.45 + i * 0.8 + 0.4, 0, 1.1, 0.8, 1.1, pick(rand, rand() < 0.2 ? MOSS : STONE), true,
      0, rand(), 0);
  }
  if (drums > 3) add('block', 0, 0.45 + drums * 0.8 + 0.2, 0, 1.5, 0.4, 1.5, pick(rand, STONE), true);
}

function arch(rand: Rand, add: Add) {
  const yaw = rand() * Math.PI;
  const at = (kind: PartKind, along: number, y: number, sx: number, sy: number, sz: number, roll = 0) =>
    add(kind, Math.cos(yaw) * along, y, -Math.sin(yaw) * along, sx, sy, sz,
      pick(rand, rand() < 0.15 ? MOSS : STONE), true, 0, yaw, roll);
  for (const side of [-1.8, 1.8]) {
    for (let i = 0; i < 4; i++) at('block', side, 0.4 + i * 0.8, 1, 0.8, 1);
  }
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * Math.PI;
    at('block', -Math.cos(a) * 1.8, 3.25 + Math.sin(a) * 1.5, 0.75, 1, 0.95, -a + Math.PI / 2);
  }
}

function tower(rand: Rand, add: Add) {
  const rings = 6 + Math.floor(rand() * 5);
  const n = 10;
  const radius = 2.1;
  const door = Math.floor(rand() * n);
  for (let r = 0; r < rings; r++) {
    for (let i = 0; i < n; i++) {
      if (r < 3 && i === door) continue;
      if (r >= rings - 2 && rand() < 0.45) continue; // broken crown
      const a = ((i + (r % 2) * 0.5) / n) * Math.PI * 2;
      add('block', Math.cos(a) * radius, 0.4 + r * 0.82, Math.sin(a) * radius, 0.8, 0.82, 1.36,
        pick(rand, r < 2 && rand() < 0.4 ? MOSS : STONE), true, 0, -a, 0);
    }
  }
}

function crystalTree(rand: Rand, add: Add) {
  const h = 2.4 + rand() * 2;
  add('crystal', 0, h / 2, 0, 0.9, h * 1.25, 0.9, '#BFE4F5', true);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rand();
    const y = h * (0.45 + rand() * 0.5);
    add('crystal', Math.cos(a) * 0.65, y, Math.sin(a) * 0.65, 0.55, 1.5 + rand(), 0.55,
      pick(rand, ['#9FD4F2', '#D6F1FF', '#B9C9F5']), false, Math.sin(a) * 0.8, 0, -Math.cos(a) * 0.8);
  }
}

/** The same seed and chunk always give the same props, and a prop keeps its index for life. */
export function generateProps(
  terrain: Terrain, cx: number, cz: number, keepClear: { x: number; z: number },
): Prop[] {
  const rand = rng(hashSeed(terrain.seed, cx, cz));
  const size = WORLD.chunkSize / CELLS;
  const w: BiomeWeights = { meadow: 0, ruins: 0, frost: 0 };
  const props: Prop[] = [];
  const euler = new Euler();

  for (let index = 0; index < CELLS * CELLS; index++) {
    // One independent stream per cell, so tuning one prop type never reshuffles the others.
    const r = rng(Math.floor(rand() * 4294967296));
    const x = cx * WORLD.chunkSize + ((index % CELLS) + 0.2 + r() * 0.6) * size;
    const z = cz * WORLD.chunkSize + (Math.floor(index / CELLS) + 0.2 + r() * 0.6) * size;
    terrain.weights(x, z, w);
    const roll = r();
    const dice = r();
    let build: (rand: Rand, add: Add) => void;
    let footprint: number;
    if (roll < w.meadow) {
      if (dice < 0.2) [build, footprint] = [tree, 0.6];
      else if (dice < 0.28) [build, footprint] = [(q, a) => rock(q, a, ['#B9BFC4', '#A9B4B0']), 1];
      else continue;
    } else if (roll < w.meadow + w.ruins) {
      if (dice < 0.16) [build, footprint] = [pillar, 1];
      else if (dice < 0.23) [build, footprint] = [arch, 2.4];
      else if (dice < 0.29) [build, footprint] = [tower, 2.9];
      else if (dice < 0.36) [build, footprint] = [(q, a) => rock(q, a, STONE), 1];
      else continue;
    } else if (dice < 0.22) [build, footprint] = [crystalTree, 0.6];
    else if (dice < 0.32) [build, footprint] = [(q, a) => rock(q, a, ['#D8EEFA', '#B7D9EE']), 1];
    else continue;

    if (Math.hypot(x - keepClear.x, z - keepClear.z) < footprint + 5) continue;
    if (props.some((p) => Math.hypot(p.x - x, p.z - z) < p.footprint + footprint + 0.4)) continue;

    // Sit on the lowest ground under the footprint, so slopes never show a gap.
    let y = terrain.heightAt(x, z);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      y = Math.min(y, terrain.heightAt(x + Math.cos(a) * footprint * 0.9, z + Math.sin(a) * footprint * 0.9));
    }
    y -= 0.12;

    const parts: Part[] = [];
    build(r, (kind, px, py, pz, sx, sy, sz, color, solid = false, rx = 0, ry = 0, rz = 0) => {
      const position = new Vector3(x + px, y + py, z + pz);
      const quaternion = new Quaternion().setFromEuler(euler.set(rx, ry, rz, 'YXZ'));
      const scale = new Vector3(sx, sy, sz);
      parts.push({
        kind, position, quaternion, scale, solid, color: new Color(color),
        matrix: new Matrix4().compose(position, quaternion, scale),
      });
    });
    props.push({ index, x, y, z, footprint, parts });
  }
  return props;
}
