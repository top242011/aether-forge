import RAPIER from '@dimforge/rapier3d-compat';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { beforeAll, describe, expect, test } from 'vitest';
import { WORLD } from '../config/contracts';
import { ChunkManager } from './ChunkManager';
import { Debris, MAX_DEBRIS } from './debris';
import { chunkId, DestructionDeltaStore, type DeltaStorage } from './delta';
import { createPlayer, CENTER_HEIGHT } from './player';
import { generateProps } from './props';
import { MAX_CRATER_DEPTH, Terrain } from './terrain';

beforeAll(() => RAPIER.init());

const memory = (initial?: string): DeltaStorage & { value: string | null } => ({
  value: initial ?? null,
  getItem() { return this.value; },
  setItem(_key: string, value: string) { this.value = value; },
});

function setup(seed = 3, storage: DeltaStorage = memory()) {
  const terrain = new Terrain(seed, new DestructionDeltaStore(seed, storage));
  const scene = new Scene();
  const physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const chunks = new ChunkManager(scene, physics, terrain, terrain.findSpawn());
  return { terrain, scene, physics, chunks };
}

/** Heights and normals along the border shared by chunk 0,0 (east side) and chunk 1,0 (west side). */
function border(chunks: ChunkManager) {
  const side = WORLD.chunkSegments + 1;
  const read = (id: string, column: number) => {
    const geometry = chunks.chunks.get(id)!.mesh.geometry;
    const p = geometry.getAttribute('position');
    const n = geometry.getAttribute('normal');
    return Array.from({ length: side }, (_, j) => {
      const v = j * side + column;
      return [p.getY(v), n.getX(v), n.getY(v), n.getZ(v)];
    });
  };
  return [read('0,0', side - 1), read('1,0', 0)];
}

describe('terrain', () => {
  test('is deterministic per seed', () => {
    const a = setup(11).terrain;
    const b = setup(11).terrain;
    const c = setup(12).terrain;
    const sample = (t: Terrain) => [0, 13.7, 250, -901].map((x) => t.heightAt(x, x / 3));
    expect(sample(a)).toEqual(sample(b));
    expect(sample(a)).not.toEqual(sample(c));
    const layout = (t: Terrain) => generateProps(t, 2, -1, { x: 0, z: 0 })
      .map((p) => [p.index, p.x, p.y, p.z, p.parts.length]);
    expect(layout(a)).toEqual(layout(b));
  });

  test('spawns in a meadow', () => {
    for (const seed of [1, 2, 3, 99]) {
      const { terrain } = setup(seed);
      const { x, z } = terrain.findSpawn();
      expect(terrain.biomeAt(x, z)).toBe('sunlit_meadow');
    }
  });

  test('shared borders match before and after a crater that crosses them', () => {
    const { chunks, terrain } = setup();
    chunks.flush(16, 16);
    let [west, east] = border(chunks);
    expect(west).toEqual(east);
    const before = terrain.heightAt(32, 16);
    chunks.impact(31.2, 16, 4, 2);
    chunks.update(16, 16);
    [west, east] = border(chunks);
    expect(west).toEqual(east);
    expect(terrain.heightAt(32, 16)).toBeLessThan(before - 1);
  });

  test('a crater just short of a border still keeps its normals seamless', () => {
    const { chunks } = setup();
    chunks.flush(16, 16);
    chunks.impact(28, 16, 3.8, 3); // ends 0.2 short of x = 32, within the normal sampling margin
    chunks.update(16, 16);
    const [west, east] = border(chunks);
    expect(west).toEqual(east);
  });

  test('crater depth is clamped', () => {
    const { terrain } = setup();
    const base = terrain.heightAt(8, 8);
    for (let i = 0; i < 20; i++) terrain.deltas.addCrater({ x: 8, z: 8, radius: 5, depth: 3 });
    expect(base - terrain.heightAt(8, 8)).toBeCloseTo(MAX_CRATER_DEPTH, 5);
  });

  test('collider matches heightAt, including inside a crater', () => {
    const { chunks, terrain, physics } = setup();
    chunks.flush(16, 16);
    for (const prop of chunks.chunks.get('0,0')!.props) chunks.impact(prop.x, prop.z, 1, 0.01);
    chunks.impact(10, 20, 4, 3);
    chunks.update(16, 16);
    physics.step();
    for (const [x, z] of [[10.1, 20.2], [11.33, 18.9], [0.4, 0.3], [31.9, 5.1], [17.77, 29.3]]) {
      const hit = physics.castRay(new RAPIER.Ray({ x, y: 50, z }, { x: 0, y: -1, z: 0 }), 100, true)!;
      expect(50 - hit.timeOfImpact).toBeCloseTo(terrain.heightAt(x, z), 2);
    }
  });
});

describe('destruction deltas', () => {
  test('round trip through storage', () => {
    const storage = memory();
    const store = new DestructionDeltaStore(5, storage);
    store.addCrater({ x: 32, z: 32, radius: 3, depth: 2 });
    store.destroyProp('0,0', 4);
    store.destroyProp('0,0', 4);
    store.save();
    const loaded = new DestructionDeltaStore(5, storage);
    for (const id of ['0,0', '1,0', '0,1', '1,1']) expect(loaded.get(id)?.craters).toHaveLength(1);
    expect(loaded.get('0,0')?.destroyedProps).toEqual([4]);
  });

  test('ignores corrupt data', () => {
    for (const bad of ['{', 'null', '42', '{"v":2}', '{"v":1,"chunks":7}']) {
      expect(new DestructionDeltaStore(1, memory(bad)).get('0,0')).toBeUndefined();
    }
    const partly = JSON.stringify({
      v: 1,
      chunks: {
        '0,0': { craters: [{ x: 1, z: 1, radius: -1, depth: 1 }, null, { x: 1, z: 1, radius: 2, depth: 1 }], destroyedProps: ['a', 2] },
        nonsense: { craters: [] },
        '1,0': null,
      },
    });
    const store = new DestructionDeltaStore(1, memory(partly));
    expect(store.get('0,0')).toEqual({ craters: [{ x: 1, z: 1, radius: 2, depth: 1 }], destroyedProps: [2] });
    expect(store.get('nonsense')).toBeUndefined();
  });

  test('keeps working when storage is full or throws', () => {
    const full: DeltaStorage = {
      getItem() { throw new Error('denied'); },
      setItem() { throw new Error('QuotaExceededError'); },
    };
    const store = new DestructionDeltaStore(1, full);
    store.addCrater({ x: 4, z: 4, radius: 2, depth: 1 });
    expect(() => store.save()).not.toThrow();
    expect(store.storageFailed).toBe(true);
    expect(store.get('0,0')?.craters).toHaveLength(1);
  });

  test('craters and destroyed props survive unload and reload', () => {
    const storage = memory();
    const first = setup(3, storage);
    first.chunks.flush(16, 16);
    const prop = [...first.chunks.chunks.values()].flatMap((c) => c.props)[0];
    expect(first.chunks.impact(prop.x, prop.z, 3, 2).map((p) => p.index)).toContain(prop.index);
    first.chunks.update(16, 16);
    const height = first.terrain.heightAt(prop.x, prop.z);
    first.chunks.flush(1000, 1000);
    first.chunks.flush(16, 16);
    const standing = (m: ChunkManager) => [...m.chunks.values()].flatMap((c) => c.props)
      .filter((p) => p.x === prop.x && p.z === prop.z);
    expect(standing(first.chunks)).toHaveLength(0);

    const second = setup(3, storage);
    second.chunks.flush(16, 16);
    expect(standing(second.chunks)).toHaveLength(0);
    expect(second.terrain.heightAt(prop.x, prop.z)).toBe(height);
  });
});

describe('streaming', () => {
  test('keeps a 5x5 set, swapping one row when the player crosses a border', () => {
    const { chunks, physics, scene } = setup();
    const expected = (cx: number) => {
      const ids: string[] = [];
      for (let x = cx - 2; x <= cx + 2; x++) for (let z = -2; z <= 2; z++) ids.push(chunkId(x, z));
      return ids.sort();
    };
    chunks.flush(16, 16);
    expect([...chunks.chunks.keys()].sort()).toEqual(expected(0));
    const dropped = chunks.chunks.get('-2,0')!;
    let disposed = false;
    dropped.mesh.geometry.addEventListener('dispose', () => { disposed = true; });

    chunks.update(40, 16);
    expect(disposed).toBe(true);
    expect(chunks.pending).toBe(4); // one build per update
    for (let i = 0; i < 4; i++) chunks.update(40, 16);
    expect([...chunks.chunks.keys()].sort()).toEqual(expected(1));

    chunks.dispose();
    expect(physics.colliders.len()).toBe(0);
    expect(scene.children).toHaveLength(0);
  });

  test('a 1 km walk leaves no border mismatch and no leaked chunks or colliders', () => {
    const { chunks, physics } = setup(1);
    chunks.flush(0, 16);
    const side = WORLD.chunkSegments + 1;
    for (let x = 0; x <= 1000; x += 8) {
      for (let i = 0; i < 6; i++) chunks.update(x, 16);
      expect(chunks.chunks.size).toBe(25);
      for (const chunk of chunks.chunks.values()) {
        const next = chunks.chunks.get(chunkId(chunk.cx + 1, chunk.cz));
        if (!next) continue;
        const a = chunk.mesh.geometry.getAttribute('position');
        const b = next.mesh.geometry.getAttribute('position');
        for (let j = 0; j < side; j++) {
          if (a.getY(j * side + side - 1) !== b.getY(j * side)) throw new Error(`seam at x=${x}`);
        }
      }
    }
    const expected = [...chunks.chunks.values()]
      .reduce((n, c) => n + 1 + [...c.propColliders.values()].reduce((m, list) => m + list.length, 0), 0);
    expect(physics.colliders.len()).toBe(expected);
  }, 60_000);
});

describe('play', () => {
  test('debris is pooled and capped', () => {
    const { scene, physics, terrain } = setup();
    const debris = new Debris(scene, physics, terrain);
    const v = new Vector3(0, 5, 0);
    for (let i = 0; i < MAX_DEBRIS + 50; i++) {
      debris.spawn('block', v, new PerspectiveCamera().quaternion, new Vector3(1, 1, 1), { r: 1, g: 1, b: 1 } as never, v);
    }
    expect(debris.bodies).toBe(MAX_DEBRIS);
    expect(physics.bodies.len()).toBe(MAX_DEBRIS);
  });

  test('player stays above ground while running through unbuilt chunks and craters', () => {
    const { chunks, terrain, physics, scene } = setup();
    const start = { x: 16, z: 16 };
    chunks.flush(start.x, start.z);
    const controls = { moveX: 0, moveY: 1, jump: false, yaw: -Math.PI / 2, pitch: 0.2 };
    const player = createPlayer(scene, physics, new PerspectiveCamera(), terrain, controls, start);
    for (let i = 0; i < 900; i++) {
      controls.jump = i % 97 === 0;
      if (i % 120 === 60) chunks.impact(player.position.x, player.position.z, 4, 3);
      player.step(1 / 60);
      physics.step();
      if (i < 450) chunks.update(player.position.x, player.position.z); // then outrun the streaming
      expect(player.position.y - CENTER_HEIGHT).toBeGreaterThan(terrain.heightAt(player.position.x, player.position.z) - 0.1);
    }
    expect(player.position.x).toBeGreaterThan(60);
  });
});
