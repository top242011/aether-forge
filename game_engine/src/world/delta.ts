import { WORLD } from '../config/contracts';

export interface Crater { x: number; z: number; radius: number; depth: number }
export interface ChunkDelta {
  craters: Crater[]; // world coordinates
  destroyedProps: number[]; // deterministic prop index within the chunk
}
export type DeltaStorage = Pick<Storage, 'getItem' | 'setItem'>;

export const chunkId = (cx: number, cz: number) => `${cx},${cz}`;
export const chunkCoord = (v: number) => Math.floor(v / WORLD.chunkSize);

/** Normals sample one cell past the border, so a chunk must know craters that close to it. */
const MARGIN = WORLD.chunkSize / WORLD.chunkSegments;
const MAX_RADIUS = 16;

/** Ids of every chunk whose square, grown by `margin`, intersects the circle. */
export function chunksTouching(x: number, z: number, radius: number, margin = 0): [number, number][] {
  const size = WORLD.chunkSize;
  const reach = radius + margin;
  const out: [number, number][] = [];
  for (let cx = chunkCoord(x - reach); cx <= chunkCoord(x + reach); cx++) {
    for (let cz = chunkCoord(z - reach); cz <= chunkCoord(z + reach); cz++) {
      const dx = Math.max(cx * size - margin - x, 0, x - (cx + 1) * size - margin);
      const dz = Math.max(cz * size - margin - z, 0, z - (cz + 1) * size - margin);
      if (dx * dx + dz * dz <= radius * radius) out.push([cx, cz]);
    }
  }
  return out;
}

const isCrater = (c: unknown): c is Crater => {
  const o = c as Crater;
  return !!o && [o.x, o.z, o.radius, o.depth].every(Number.isFinite)
    && o.radius > 0 && o.radius <= MAX_RADIUS && o.depth > 0;
};

export class DestructionDeltaStore {
  private chunks = new Map<string, ChunkDelta>();
  private key: string;
  private storage: DeltaStorage | null;
  /** True once a save was refused (quota, privacy mode). Deltas then live in memory only. */
  storageFailed = false;

  constructor(seed: number, storage: DeltaStorage | null) {
    this.key = `aether-forge:deltas:${seed}`;
    this.storage = storage;
    this.load();
  }

  get(id: string): ChunkDelta | undefined {
    return this.chunks.get(id);
  }

  private entry(id: string): ChunkDelta {
    let delta = this.chunks.get(id);
    if (!delta) this.chunks.set(id, (delta = { craters: [], destroyedProps: [] }));
    return delta;
  }

  /** Writes the crater to every chunk it overlaps and returns those chunks. */
  addCrater(crater: Crater): [number, number][] {
    if (!isCrater(crater)) return [];
    const touched = chunksTouching(crater.x, crater.z, crater.radius, MARGIN);
    for (const [cx, cz] of touched) this.entry(chunkId(cx, cz)).craters.push({ ...crater });
    return touched;
  }

  isDestroyed(id: string, prop: number): boolean {
    return this.chunks.get(id)?.destroyedProps.includes(prop) ?? false;
  }

  destroyProp(id: string, prop: number): void {
    if (!this.isDestroyed(id, prop)) this.entry(id).destroyedProps.push(prop);
  }

  save(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.key, JSON.stringify({ v: 1, chunks: Object.fromEntries(this.chunks) }));
      this.storageFailed = false;
    } catch (error) {
      if (!this.storageFailed) console.warn('Destruction could not be saved; keeping it in memory.', error);
      this.storageFailed = true;
    }
  }

  /** Anything unreadable is dropped entry by entry; a bad save never stops the game. */
  private load(): void {
    try {
      const raw = this.storage?.getItem(this.key);
      if (!raw) return;
      const data = JSON.parse(raw) as { v?: unknown; chunks?: Record<string, Partial<ChunkDelta>> };
      if (data?.v !== 1 || typeof data.chunks !== 'object' || !data.chunks) return;
      for (const [id, d] of Object.entries(data.chunks)) {
        if (!/^-?\d+,-?\d+$/.test(id) || !d) continue;
        this.chunks.set(id, {
          craters: Array.isArray(d.craters) ? d.craters.filter(isCrater) : [],
          destroyedProps: Array.isArray(d.destroyedProps)
            ? d.destroyedProps.filter((i) => Number.isInteger(i) && i >= 0)
            : [],
        });
      }
    } catch (error) {
      console.warn('Ignoring unreadable destruction save.', error);
    }
  }
}
