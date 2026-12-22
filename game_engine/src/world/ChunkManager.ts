import RAPIER, { type Collider, type World } from '@dimforge/rapier3d-compat';
import {
  BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, type Material,
  Quaternion, type Scene, Vector3,
} from 'three';
import { LAYERS, WORLD } from '../config/contracts';
import { chunkCoord, chunkId, chunksTouching, type Crater } from './delta';
import { flowerGeometry, grassMaterial, partGeometries, toonMaterial, tuftGeometry } from './materials';
import { hashSeed, rng, smoothstep } from './noise';
import { generateProps, MAX_FOOTPRINT, PART_KINDS, type Part, type PartKind, type Prop } from './props';
import { CELL, craterDepth, type BiomeWeights, type Terrain } from './terrain';

const SIZE = WORLD.chunkSize;
const SEG = WORLD.chunkSegments;
const SIDE = SEG + 1;
const PADDED = SIDE + 2;
const GRASS_MAX = 3400;
const FLOWER_MAX = 260;
const PART_CAPACITY: Record<PartKind, number> = {
  block: 8000, drum: 1500, trunk: 3000, foliage: 2500, rock: 2000, crystal: 3000,
};

export interface Chunk {
  cx: number;
  cz: number;
  id: string;
  mesh: Mesh<BufferGeometry, Material>;
  grass: InstancedMesh;
  flowers: InstancedMesh;
  grassTotal: number;
  /** Generated heights and biome colours on a grid one cell wider than the chunk. */
  base: Float64Array;
  tint: Float32Array;
  heights: Float64Array;
  collider: Collider | null;
  props: Prop[];
  propColliders: Map<number, Collider[]>;
}

const GROUND = {
  meadowA: new Color('#8FCB6B'), meadowB: new Color('#74B866'), meadowC: new Color('#A9D474'),
  ruinsA: new Color('#C9BF8A'), ruinsB: new Color('#B3A98C'), ruinsC: new Color('#9FB078'),
  frostA: new Color('#E6F0FA'), frostB: new Color('#CBDDF2'), frostC: new Color('#F4F9FF'),
  dirt: new Color('#B08D6A'), dirtDeep: new Color('#8A6E5E'),
};
const FLOWERS = ['#FFFFFF', '#FFE27A', '#BFA8F0', '#9FC8FF', '#FFB3C1'].map((c) => new Color(c));

/** Shared by every chunk; matches the Rapier heightfield diagonal. */
function terrainIndex(): Uint16Array {
  const index = new Uint16Array(SEG * SEG * 6);
  let i = 0;
  for (let z = 0; z < SEG; z++) {
    for (let x = 0; x < SEG; x++) {
      const a = z * SIDE + x;
      const b = a + SIDE;
      index[i++] = a; index[i++] = b; index[i++] = a + 1;
      index[i++] = b; index[i++] = b + 1; index[i++] = a + 1;
    }
  }
  return index;
}

export class ChunkManager {
  readonly chunks = new Map<string, Chunk>();
  readonly group = new Group();
  /** Chunk builds allowed per update; the chunk under the player is never delayed. */
  buildsPerUpdate = 1;
  private queue: [number, number][] = [];
  private dirty = new Set<string>();
  private propsDirty = false;
  private center = '';
  private index = terrainIndex();
  private terrainMaterial = toonMaterial({ vertexColors: true });
  private grassMat = grassMaterial();
  private tuft = tuftGeometry(9);
  private flower = flowerGeometry();
  private geometries = partGeometries();
  private partMaterial = toonMaterial();
  private foliageMaterial = toonMaterial({ nearFade: true });
  readonly partMeshes = {} as Record<PartKind, InstancedMesh>;

  private scene: Scene;
  private physics: World;
  private terrain: Terrain;
  private spawn: { x: number; z: number };

  constructor(scene: Scene, physics: World, terrain: Terrain, spawn: { x: number; z: number }) {
    this.scene = scene;
    this.physics = physics;
    this.terrain = terrain;
    this.spawn = spawn;
    for (const kind of PART_KINDS) {
      const mesh = new InstancedMesh(
        this.geometries[kind], kind === 'foliage' ? this.foliageMaterial : this.partMaterial, PART_CAPACITY[kind]);
      mesh.count = 0;
      mesh.setColorAt(0, GROUND.dirt);
      mesh.frustumCulled = false; // one mesh spans every loaded chunk
      mesh.castShadow = mesh.receiveShadow = true;
      this.partMeshes[kind] = mesh;
      this.group.add(mesh);
    }
    scene.add(this.group);
  }

  get pending(): number {
    return this.queue.length;
  }

  /** Streams chunks around (x, z) and applies queued rebuilds: at most one per chunk per call. */
  update(x: number, z: number): void {
    const cx = chunkCoord(x);
    const cz = chunkCoord(z);
    if (chunkId(cx, cz) !== this.center) this.recenter(cx, cz);

    let built = 0;
    if (!this.chunks.has(this.center)) {
      this.build(cx, cz);
      this.queue = this.queue.filter(([a, b]) => a !== cx || b !== cz);
      built++;
    }
    while (built < this.buildsPerUpdate && this.queue.length) {
      const [a, b] = this.queue.shift()!;
      this.build(a, b);
      built++;
    }

    for (const id of this.dirty) {
      const chunk = this.chunks.get(id);
      if (chunk) this.reshape(chunk);
    }
    this.dirty.clear();
    if (this.propsDirty) this.writeParts();

    // Thin out far grass. Instances are in random order, so any prefix is evenly spread.
    for (const c of this.chunks.values()) {
      const d = Math.hypot((c.cx + 0.5) * SIZE - x, (c.cz + 0.5) * SIZE - z);
      c.grass.count = Math.floor(c.grassTotal * (1 - 0.7 * smoothstep(22, 62, d)));
      c.grass.visible = c.flowers.visible = d < FOG_GRASS_LIMIT;
    }
  }

  /** Builds everything queued at once (first load). */
  flush(x: number, z: number): void {
    const budget = this.buildsPerUpdate;
    this.buildsPerUpdate = Infinity;
    this.update(x, z);
    this.buildsPerUpdate = budget;
  }

  private recenter(cx: number, cz: number): void {
    this.center = chunkId(cx, cz);
    const r = WORLD.activeRadius;
    for (const chunk of this.chunks.values()) {
      if (Math.abs(chunk.cx - cx) > r || Math.abs(chunk.cz - cz) > r) this.unload(chunk);
    }
    this.queue = [];
    for (let a = cx - r; a <= cx + r; a++) {
      for (let b = cz - r; b <= cz + r; b++) {
        if (!this.chunks.has(chunkId(a, b))) this.queue.push([a, b]);
      }
    }
    this.queue.sort((p, q) => Math.hypot(p[0] - cx, p[1] - cz) - Math.hypot(q[0] - cx, q[1] - cz));
  }

  private build(cx: number, cz: number): void {
    const id = chunkId(cx, cz);
    if (this.chunks.has(id)) return;
    const terrain = this.terrain;
    const base = new Float64Array(PADDED * PADDED);
    const tint = new Float32Array(SIDE * SIDE * 3);
    const w: BiomeWeights = { meadow: 0, ruins: 0, frost: 0 };
    const color = new Color();
    const tmp = new Color();
    for (let j = 0; j < PADDED; j++) {
      for (let i = 0; i < PADDED; i++) {
        base[j * PADDED + i] = terrain.baseHeight(cx * SIZE + (i - 1) * CELL, cz * SIZE + (j - 1) * CELL);
      }
    }
    for (let j = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++) {
        this.groundColor(cx * SIZE + i * CELL, cz * SIZE + j * CELL, w, color, tmp);
        color.toArray(tint, (j * SIDE + i) * 3);
      }
    }

    const geometry = new BufferGeometry();
    const position = new Float32Array(SIDE * SIDE * 3);
    for (let j = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++) {
        position[(j * SIDE + i) * 3] = i * CELL;
        position[(j * SIDE + i) * 3 + 2] = j * CELL;
      }
    }
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(SIDE * SIDE * 3), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(SIDE * SIDE * 3), 3));
    geometry.setIndex(new BufferAttribute(this.index, 1));

    const mesh = new Mesh(geometry, this.terrainMaterial);
    mesh.position.set(cx * SIZE, 0, cz * SIZE);
    mesh.receiveShadow = true;
    mesh.layers.enable(LAYERS.occluder);
    const grass = new InstancedMesh(this.tuft, this.grassMat, GRASS_MAX);
    const flowers = new InstancedMesh(this.flower, this.grassMat, FLOWER_MAX);
    for (const m of [grass, flowers]) {
      m.position.copy(mesh.position);
      m.receiveShadow = true;
      m.setColorAt(0, GROUND.dirt);
    }

    const chunk: Chunk = {
      cx, cz, id, mesh, grass, flowers, grassTotal: 0, base, tint,
      heights: new Float64Array(PADDED * PADDED), collider: null,
      props: generateProps(terrain, cx, cz, this.spawn).filter((p) => !terrain.deltas.isDestroyed(id, p.index)),
      propColliders: new Map(),
    };
    for (const prop of chunk.props) chunk.propColliders.set(prop.index, this.collidersFor(prop.parts));
    this.reshape(chunk);
    this.group.add(mesh, grass, flowers);
    this.chunks.set(id, chunk);
    this.propsDirty = true;
  }

  private groundColor(x: number, z: number, w: BiomeWeights, out: Color, tmp: Color): Color {
    this.terrain.weights(x, z, w);
    const a = smoothstep(-0.25, 0.35, this.terrain.patch(x / 17, z / 17));
    const b = smoothstep(0.25, 0.6, this.terrain.patch(x / 6 + 40, z / 6));
    out.setRGB(0, 0, 0);
    const add = (k: number, c0: Color, c1: Color, c2: Color) => {
      tmp.copy(c0).lerp(c1, a).lerp(c2, b);
      out.r += tmp.r * k; out.g += tmp.g * k; out.b += tmp.b * k;
    };
    add(w.meadow, GROUND.meadowA, GROUND.meadowB, GROUND.meadowC);
    add(w.ruins, GROUND.ruinsA, GROUND.ruinsB, GROUND.ruinsC);
    add(w.frost, GROUND.frostA, GROUND.frostB, GROUND.frostC);
    return out;
  }

  /** Applies craters to a chunk: mesh, normals, collider and ground cover. */
  private reshape(chunk: Chunk): void {
    const { base, heights, tint, mesh } = chunk;
    const craters = this.terrain.deltas.get(chunk.id)?.craters;
    const ox = chunk.cx * SIZE;
    const oz = chunk.cz * SIZE;
    for (let j = 0; j < PADDED; j++) {
      for (let i = 0; i < PADDED; i++) {
        const k = j * PADDED + i;
        heights[k] = base[k] - craterDepth(ox + (i - 1) * CELL, oz + (j - 1) * CELL, craters);
      }
    }

    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position') as BufferAttribute;
    const normal = geometry.getAttribute('normal') as BufferAttribute;
    const color = geometry.getAttribute('color') as BufferAttribute;
    const c = new Color();
    for (let j = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++) {
        const v = j * SIDE + i;
        const k = (j + 1) * PADDED + i + 1;
        position.setY(v, heights[k]);
        const nx = heights[k - 1] - heights[k + 1];
        const nz = heights[k - PADDED] - heights[k + PADDED];
        const inv = 1 / Math.hypot(nx, 2 * CELL, nz);
        normal.setXYZ(v, nx * inv, 2 * CELL * inv, nz * inv);
        c.fromArray(tint, v * 3);
        const depth = base[k] - heights[k];
        if (depth > 0) {
          // Deeper soil is darker and the walls are shaded, so a crater reads as a hollow.
          c.lerp(GROUND.dirt, smoothstep(0.04, 0.5, depth)).lerp(GROUND.dirtDeep, smoothstep(0.5, 2.4, depth));
          c.multiplyScalar(1 - 0.3 * smoothstep(0.02, 0.22, 1 - 2 * CELL * inv));
        }
        color.setXYZ(v, c.r, c.g, c.b);
      }
    }
    position.needsUpdate = normal.needsUpdate = color.needsUpdate = true;
    geometry.computeBoundingSphere();

    if (chunk.collider) this.physics.removeCollider(chunk.collider, true);
    // Heightfield samples are column-major: rows run along z, columns along x.
    const samples = new Float32Array(SIDE * SIDE);
    for (let i = 0; i < SIDE; i++) {
      for (let j = 0; j < SIDE; j++) samples[i * SIDE + j] = heights[(j + 1) * PADDED + i + 1];
    }
    chunk.collider = this.physics.createCollider(
      RAPIER.ColliderDesc.heightfield(SEG, SEG, samples, { x: SIZE, y: 1, z: SIZE },
        RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES)
        .setTranslation(ox + SIZE / 2, 0, oz + SIZE / 2),
    );

    this.plant(chunk, craters);
  }

  private plant(chunk: Chunk, craters: Crater[] | undefined): void {
    const { grass, flowers, cx, cz } = chunk;
    const rand = rng(hashSeed(this.terrain.seed ^ 0x6a09, cx, cz));
    const w: BiomeWeights = { meadow: 0, ruins: 0, frost: 0 };
    const matrix = new Matrix4();
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const p = new Vector3();
    const s = new Vector3();
    const color = new Color();
    const tmp = new Color();
    const surface = (x: number, z: number) => {
      const gx = x / CELL;
      const gz = z / CELL;
      const i = Math.min(SEG - 1, Math.floor(gx));
      const j = Math.min(SEG - 1, Math.floor(gz));
      const u = gx - i;
      const v = gz - j;
      const h = chunk.heights;
      const k = (j + 1) * PADDED + i + 1;
      return u + v <= 1
        ? h[k] + (h[k + 1] - h[k]) * u + (h[k + PADDED] - h[k]) * v
        : h[k + PADDED + 1] + (h[k + PADDED] - h[k + PADDED + 1]) * (1 - u) + (h[k + 1] - h[k + PADDED + 1]) * (1 - v);
    };

    let count = 0;
    for (let n = 0; n < GRASS_MAX; n++) {
      const x = rand() * SIZE;
      const z = rand() * SIZE;
      const keep = rand();
      const yaw = rand() * Math.PI * 2;
      const height = 0.75 + rand() * 0.6;
      this.groundColor(cx * SIZE + x, cz * SIZE + z, w, color, tmp);
      if (keep > w.meadow + w.ruins * 0.22 + w.frost * 0.025) continue;
      if (craterDepth(cx * SIZE + x, cz * SIZE + z, craters) > 0.08) continue;
      const tall = height * (w.meadow + 0.6 * w.ruins + 0.5 * w.frost);
      matrix.compose(p.set(x, surface(x, z) - 0.04, z), q.setFromAxisAngle(up, yaw), s.set(1, tall, 1));
      grass.setMatrixAt(count, matrix);
      grass.setColorAt(count++, color);
    }
    chunk.grassTotal = grass.count = count;

    count = 0;
    for (let cluster = 0; cluster < 40; cluster++) {
      const mx = rand() * SIZE;
      const mz = rand() * SIZE;
      const hue = FLOWERS[Math.floor(rand() * FLOWERS.length)];
      this.terrain.weights(cx * SIZE + mx, cz * SIZE + mz, w);
      const wanted = rand() < w.meadow;
      for (let n = 0; n < 6; n++) {
        const x = Math.min(SIZE, Math.max(0, mx + (rand() - 0.5) * 3));
        const z = Math.min(SIZE, Math.max(0, mz + (rand() - 0.5) * 3));
        const scale = 0.7 + rand() * 0.6;
        if (!wanted || craterDepth(cx * SIZE + x, cz * SIZE + z, craters) > 0.08) continue;
        matrix.compose(p.set(x, surface(x, z), z), q.identity(), s.set(scale, scale, scale));
        flowers.setMatrixAt(count, matrix);
        flowers.setColorAt(count++, hue);
      }
    }
    flowers.count = count;

    for (const m of [grass, flowers]) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    }
    // Bounds over every planted instance, taken before the distance thinning.
    grass.computeBoundingSphere();
    flowers.computeBoundingSphere();
  }

  private collidersFor(parts: Part[]): Collider[] {
    return parts.filter((part) => part.solid).map((part) => {
      const { scale: s, position: p, quaternion: q, kind } = part;
      const desc = kind === 'block' ? RAPIER.ColliderDesc.cuboid(s.x / 2, s.y / 2, s.z / 2)
        : kind === 'rock' ? RAPIER.ColliderDesc.ball((s.x + s.y + s.z) / 6)
          : RAPIER.ColliderDesc.cylinder(s.y / 2, (kind === 'trunk' ? 0.4 : 0.45) * s.x);
      return this.physics.createCollider(desc.setTranslation(p.x, p.y, p.z).setRotation(q));
    });
  }

  /** Crater plus prop destruction. Returns the destroyed props so debris can be spawned. */
  impact(x: number, z: number, radius: number, depth: number): Prop[] {
    const deltas = this.terrain.deltas;
    const touched = deltas.addCrater({ x, z, radius, depth });
    if (!touched.length) return [];
    for (const [cx, cz] of touched) this.dirty.add(chunkId(cx, cz));

    const destroyed: Prop[] = [];
    // Props may overhang a border, and an unloaded neighbour still has to remember the damage.
    for (const [cx, cz] of chunksTouching(x, z, radius + MAX_FOOTPRINT)) {
      const id = chunkId(cx, cz);
      const chunk = this.chunks.get(id);
      const props = chunk?.props ?? generateProps(this.terrain, cx, cz, this.spawn);
      for (const prop of props) {
        if (deltas.isDestroyed(id, prop.index)) continue;
        if (Math.hypot(prop.x - x, prop.z - z) >= radius + prop.footprint) continue;
        deltas.destroyProp(id, prop.index);
        destroyed.push(prop);
      }
      if (!chunk) continue;
      chunk.props = chunk.props.filter((prop) => {
        if (!deltas.isDestroyed(id, prop.index)) return true;
        for (const c of chunk.propColliders.get(prop.index) ?? []) this.physics.removeCollider(c, true);
        chunk.propColliders.delete(prop.index);
        this.propsDirty = true;
        return false;
      });
    }
    deltas.save();
    return destroyed;
  }

  private writeParts(): void {
    for (const kind of PART_KINDS) this.partMeshes[kind].count = 0;
    for (const chunk of this.chunks.values()) {
      for (const prop of chunk.props) {
        for (const part of prop.parts) {
          const mesh = this.partMeshes[part.kind];
          if (mesh.count >= PART_CAPACITY[part.kind]) continue;
          mesh.setMatrixAt(mesh.count, part.matrix);
          mesh.setColorAt(mesh.count++, part.color);
        }
      }
    }
    for (const kind of PART_KINDS) {
      const mesh = this.partMeshes[kind];
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
    this.propsDirty = false;
  }

  private unload(chunk: Chunk): void {
    this.group.remove(chunk.mesh, chunk.grass, chunk.flowers);
    chunk.mesh.geometry.dispose();
    chunk.grass.dispose();
    chunk.flowers.dispose();
    if (chunk.collider) this.physics.removeCollider(chunk.collider, true);
    for (const list of chunk.propColliders.values()) {
      for (const c of list) this.physics.removeCollider(c, true);
    }
    this.chunks.delete(chunk.id);
    this.propsDirty = true;
  }

  dispose(): void {
    for (const chunk of [...this.chunks.values()]) this.unload(chunk);
    for (const mesh of Object.values(this.partMeshes)) mesh.dispose();
    for (const g of [...Object.values(this.geometries), this.tuft, this.flower]) g.dispose();
    for (const m of [this.terrainMaterial, this.grassMat, this.partMaterial, this.foliageMaterial]) m.dispose();
    this.scene.remove(this.group);
    this.queue = [];
    this.center = '';
  }
}

/** Grass is invisible behind the fog, so it is not drawn there. */
const FOG_GRASS_LIMIT = 80;
