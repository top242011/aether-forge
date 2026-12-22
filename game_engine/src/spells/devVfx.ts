// Plain stand-in for the vfx module: coloured instanced shapes, so spells can be seen. Delete with Phase 2.
import {
  CircleGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, type EventDispatcher, IcosahedronGeometry,
  InstancedMesh, Matrix4, MeshBasicMaterial, OctahedronGeometry, Quaternion, RingGeometry, type Scene, SphereGeometry,
  TorusGeometry, Vector3, type BufferGeometry,
} from 'three';
import type { GameEvents, ReactionId, VfxApi, VfxKind } from '../config/contracts';
import { ELEMENTS, type ElementId } from '../config/elements';
import { REACTION_PAIRS } from './tables';

const CAPACITY = 192;
const BURST_SECONDS = 0.4;
/** Lingering reactions, so their reach can be seen: seconds. */
const REACTION_SECONDS: Partial<Record<ReactionId, number>> = {
  FIRE_TORNADO: 3, MIST_VEIL: 5, CRYSTAL_RESONANCE: 1.6, METEOR_SINGULARITY: 1.5, DEEP_FREEZE: 2.5,
};
const FORWARD = new Vector3(0, 0, 1);

interface Slot {
  kind: VfxKind | 'burst';
  index: number;
  position: Vector3;
  rotation: Quaternion;
  scale: number;
  charge: number;
  age: number;
  life: number;
}

export function createDevVfx(scene: Scene, events?: EventDispatcher<GameEvents>) {
  const along = <T extends BufferGeometry>(g: T) => (g.rotateX(Math.PI / 2), g); // +y shapes point along +z
  const geometries: Record<VfxKind | 'burst', BufferGeometry> = {
    circle: new RingGeometry(0.85, 1, 6),
    bow: new TorusGeometry(0.45, 0.04, 6, 16, Math.PI).rotateZ(-Math.PI / 2),
    barrier: new CircleGeometry(1.1, 6),
    arrow: along(new ConeGeometry(0.14, 1.2, 6)),
    beam: along(new CylinderGeometry(0.13, 0.13, 1, 8, 1, true)).translate(0, 0, 0.5),
    orb: new SphereGeometry(0.45, 12, 8),
    lance: along(new ConeGeometry(0.25, 2.4, 8)),
    rain_drop: along(new ConeGeometry(0.12, 0.7, 5)),
    mine: new OctahedronGeometry(0.4),
    burst: new IcosahedronGeometry(1, 2),
  };
  const meshes = {} as Record<VfxKind | 'burst', InstancedMesh<BufferGeometry, MeshBasicMaterial>>;
  const free = {} as Record<VfxKind | 'burst', number[]>;
  const live = new Set<Slot>();
  const matrix = new Matrix4();
  const size = new Vector3();
  const color = new Color();
  const hidden = new Matrix4().makeScale(0, 0, 0);

  for (const kind of Object.keys(geometries) as (VfxKind | 'burst')[]) {
    const flat = kind === 'barrier' || kind === 'circle';
    const mesh = new InstancedMesh(geometries[kind], new MeshBasicMaterial({
      wireframe: kind === 'burst', transparent: kind === 'barrier', opacity: kind === 'barrier' ? 0.45 : 1,
      side: flat ? DoubleSide : undefined, depthWrite: kind !== 'barrier',
    }), CAPACITY);
    for (let i = 0; i < CAPACITY; i++) {
      mesh.setMatrixAt(i, hidden);
      mesh.setColorAt(i, color.set('#FFFFFF'));
    }
    mesh.frustumCulled = false;
    meshes[kind] = mesh;
    free[kind] = Array.from({ length: CAPACITY }, (_, i) => i);
    scene.add(mesh);
  }

  function claim(kind: VfxKind | 'burst', element: ElementId, scale: number, life: number): Slot | null {
    const index = free[kind].pop();
    if (index === undefined) return null;
    const slot: Slot = {
      kind, index, position: new Vector3(), rotation: new Quaternion(), scale, charge: 0, age: 0, life,
    };
    live.add(slot);
    meshes[kind].setColorAt(index, color.set(ELEMENTS[element][kind === 'burst' ? 'circle' : 'primary']));
    meshes[kind].instanceColor!.needsUpdate = true;
    return slot;
  }

  function drop(slot: Slot): void {
    if (!live.delete(slot)) return;
    meshes[slot.kind].setMatrixAt(slot.index, hidden);
    meshes[slot.kind].instanceMatrix.needsUpdate = true;
    free[slot.kind].push(slot.index);
  }

  const api: VfxApi = {
    attach(kind, element, position, direction, scale) {
      const slot = claim(kind, element, scale, Infinity);
      const set = (at: { x: number; y: number; z: number }, towards: { x: number; y: number; z: number }, s: number) => {
        if (!slot) return;
        slot.position.copy(at);
        slot.rotation.setFromUnitVectors(FORWARD, size.copy(towards).normalize());
        slot.scale = s;
      };
      set(position, direction, scale);
      return {
        set,
        setCharge: (charge) => {
          if (slot) slot.charge = charge;
        },
        release: () => {
          if (slot) drop(slot);
        },
      };
    },
    burst(_kind, element, position, radius) {
      claim('burst', element, radius, BURST_SECONDS)?.position.copy(position);
    },
  };

  const onReaction = ({ reaction, position }: GameEvents['reaction:triggered']) => {
    const radius = reaction === 'METEOR_SINGULARITY' ? 6 : reaction === 'MIST_VEIL' ? 5 : 3;
    for (const [i, element] of REACTION_PAIRS[reaction].entries()) {
      claim('burst', element, radius * (1 - 0.35 * i), REACTION_SECONDS[reaction] ?? 0.6)?.position.copy(position);
    }
  };
  events?.addEventListener('reaction:triggered', onReaction);

  return {
    ...api,
    get active() {
      return live.size;
    },
    update(dt: number): void {
      for (const slot of live) {
        if ((slot.age += dt) > slot.life) {
          drop(slot);
          continue;
        }
        let s = slot.scale * (1 + slot.charge * 0.6);
        if (slot.kind === 'burst') s = slot.scale * Math.min(1, 0.3 + slot.age * 4);
        if (slot.kind === 'beam') size.set(1, 1, slot.scale);
        else size.set(s, s, s);
        meshes[slot.kind].setMatrixAt(slot.index, matrix.compose(slot.position, slot.rotation, size));
        meshes[slot.kind].instanceMatrix.needsUpdate = true;
      }
    },
    dispose(): void {
      events?.removeEventListener('reaction:triggered', onReaction);
      live.clear();
      for (const mesh of Object.values(meshes)) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.dispose();
      }
    },
  };
}
