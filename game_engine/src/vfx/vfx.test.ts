import { EventDispatcher, type InstancedMesh, type Mesh, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { type GameContext, type GameEvents, REACTIONS, type VfxKind } from '../config/contracts';
import { ELEMENT_IDS } from './palette';
import { createFeel } from './feel';
import { createVfxSystem } from './index';
import { ElementFXManager, POOL_SIZE } from './manager';

const KINDS: VfxKind[] = ['circle', 'bow', 'barrier', 'arrow', 'beam', 'orb', 'lance', 'rain_drop', 'mine'];
const BURSTS = ['impact', 'shatter', 'nova'] as const;
const at = { x: 1, y: 1, z: 1 };
const ahead = { x: 0, y: 0, z: -1 };

function setup() {
  const scene = new Scene();
  const events = new EventDispatcher<GameEvents>();
  const ctx = {
    scene, events, camera: new PerspectiveCamera(), world: { heightAt: () => 0, biomeAt: () => 'sunlit_meadow' },
  } as unknown as Omit<GameContext, 'vfx'>;
  return { scene, events, vfx: createVfxSystem(ctx) };
}

const drawn = (scene: Scene) => scene.children.reduce((sum, child) => {
  if ((child as InstancedMesh).isInstancedMesh) return sum + (child as InstancedMesh).count;
  const range = (child as Mesh).geometry.drawRange.count;
  return sum + range;
}, 0);

function finite(scene: Scene) {
  for (const child of scene.children) {
    const mesh = child as InstancedMesh;
    const values = mesh.isInstancedMesh
      ? mesh.instanceMatrix.array.slice(0, mesh.count * 16)
      : mesh.geometry.getAttribute('position').array;
    if (!values.every(Number.isFinite)) return false;
  }
  return true;
}

describe('effects', () => {
  it.each(ELEMENT_IDS)('creates, draws and disposes every kind and burst for %s', (element) => {
    for (const kind of KINDS) {
      const { scene, vfx } = setup();
      const handle = vfx.attach(kind, element, at, ahead, kind === 'beam' ? 20 : 1);
      handle.setCharge(1);
      for (let i = 0; i < 20; i++) {
        handle.set({ x: 1, y: 1, z: 1 - i * 0.5 }, ahead, kind === 'beam' ? 20 : 1);
        vfx.update(1 / 60);
      }
      expect(drawn(scene), kind).toBeGreaterThan(0);
      expect(finite(scene), kind).toBe(true);
      handle.release();
      for (let i = 0; i < 30; i++) vfx.update(1 / 60);
      expect(vfx.manager.active, kind).toBe(0);
      expect(drawn(scene), kind).toBe(0);
      vfx.dispose();
      expect(scene.children).toHaveLength(0);
    }
    for (const kind of BURSTS) {
      const { scene, vfx } = setup();
      vfx.burst(kind, element, at, 3);
      vfx.update(0.1);
      expect(drawn(scene), kind).toBeGreaterThan(0);
      expect(finite(scene), kind).toBe(true);
      for (let i = 0; i < 20; i++) vfx.update(0.1);
      expect(vfx.manager.active).toBe(0);
      vfx.dispose();
    }
  });

  it.each(REACTIONS)('draws %s from the event and then expires', (reaction) => {
    const { scene, events, vfx } = setup();
    events.dispatchEvent({ type: 'reaction:triggered', reaction, position: at });
    for (let i = 0; i < 60; i++) {
      vfx.update(0.1);
      expect(finite(scene)).toBe(true);
      if (i === 8) expect(drawn(scene)).toBeGreaterThan(0);
    }
    expect(vfx.manager.active).toBe(0);
    vfx.dispose();
  });

  it('releases GPU resources on dispose', () => {
    const { scene, vfx } = setup();
    const spies = scene.children.flatMap((child) => {
      const mesh = child as Mesh;
      return [vi.spyOn(mesh.geometry, 'dispose'), vi.spyOn(mesh.material as { dispose(): void }, 'dispose')];
    });
    vfx.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalled();
  });
});

describe('pool', () => {
  it('ignores a double release and any use after release, even once the record is reused', () => {
    const manager = new ElementFXManager();
    const old = manager.attach('orb', 'fire', at, ahead, 1);
    old.release();
    old.release();
    manager.update(1);
    expect(manager.active).toBe(0);

    manager.attach('orb', 'ice', at, ahead, 2);
    old.set({ x: 9, y: 9, z: 9 }, ahead, 7);
    old.setCharge(1);
    old.release();
    manager.update(1);
    const [effect] = manager.pool.filter((e) => e.alive);
    expect(effect.element).toBe('ice');
    expect(effect.scale).toBe(2);
    expect(effect.charge).toBe(0);
    expect(effect.position).toEqual(new Vector3(1, 1, 1));
  });

  it('stays bounded when spammed and never evicts a held effect', () => {
    const manager = new ElementFXManager();
    manager.attach('barrier', 'water', at, ahead, 1);
    for (let i = 0; i < 1000; i++) manager.burst('impact', 'fire', at, 2);
    expect(manager.active).toBe(POOL_SIZE);
    expect(manager.pool.filter((e) => e.name === 'barrier' && e.held)).toHaveLength(1);
  });

  it('returns a dead handle when every record is held', () => {
    const manager = new ElementFXManager();
    for (let i = 0; i < POOL_SIZE; i++) manager.attach('orb', 'fire', at, ahead, 1);
    const extra = manager.attach('beam', 'ice', at, ahead, 5);
    extra.set(at, ahead, 3);
    extra.release();
    expect(manager.active).toBe(POOL_SIZE);
    expect(manager.pool.every((e) => e.name === 'orb' && e.held)).toBe(true);
  });
});

describe('camera impulse', () => {
  const impulse = (feel: ReturnType<typeof createFeel>, hitStopSeconds: number, shake: number) =>
    feel.impulse({ hitStopSeconds, shake });

  it('freezes game time for the hit-stop, then resumes', () => {
    const feel = createFeel(() => false);
    impulse(feel, 0.05, 0);
    expect(feel.advance(1 / 60)).toBe(0);
    expect(feel.advance(1 / 60)).toBe(0);
    expect(feel.advance(1 / 60)).toBe(0);
    expect(feel.advance(1 / 60)).toBeCloseTo(1 / 60);
  });

  it('takes the maximum of overlapping impulses', () => {
    const feel = createFeel(() => false);
    impulse(feel, 0.05, 1);
    impulse(feel, 0.05, 1);
    impulse(feel, 0.02, 0.2);
    expect(feel.advance(0.04)).toBe(0);
    expect(feel.advance(0.04)).toBeCloseTo(0.03);
    expect(feel.offset.length()).toBeLessThan(0.5);
  });

  it('shakes, decays to exactly zero and never accumulates', () => {
    const feel = createFeel(() => false);
    impulse(feel, 0, 1);
    feel.advance(1 / 60);
    expect(feel.offset.length()).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) feel.advance(1 / 60);
    expect(feel.offset.length()).toBe(0);
  });

  it('does not shake with reduced motion, but still hit-stops', () => {
    const feel = createFeel(() => true);
    impulse(feel, 0.05, 1);
    expect(feel.advance(1 / 60)).toBe(0);
    expect(feel.offset.length()).toBe(0);
  });
});
