/** Builds a blueprint into one skinned mesh per monster, plus its dark outline hull. */
import {
  BackSide, Bone, BufferAttribute, type BufferGeometry, Matrix4, MeshBasicMaterial, type MeshToonMaterial,
  Skeleton, SkinnedMesh, Sphere, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonMaterial } from '../world/materials';
import { type BodyPartNode, type MonsterBlueprint, random, SPECIES, type SpeciesId, type SubPartSpec } from './MonsterAnatomy';
import { type Anim, type HitDef, type Model, palette, partModel } from './parts';
import { scaleShape, toGeometry, type V3 } from './shapes';

export interface RigBone {
  bone: Bone;
  rest: Vector3;
  anim: Anim | null;
  /** +1 right, -1 left, so mirrored parts move as reflections. */
  side: number;
  phase: number;
  /** Vertices of this bone alone, in bone space; debris is made from these. */
  geometry: BufferGeometry | null;
}

export interface RigPart {
  id: string;
  spec: SubPartSpec;
  parent: RigPart | null;
  children: RigPart[];
  bones: RigBone[];
  hits: { bone: Bone; a: Vector3; b: Vector3; r: number }[];
  hp: number | null;
  broken: boolean;
}

export interface Rig {
  mesh: SkinnedMesh<BufferGeometry, MeshToonMaterial>;
  body: RigBone;
  bones: RigBone[];
  parts: RigPart[];
  uniforms: { uFlash: { value: number }; uFrost: { value: number } };
  /** Torso centre above the ground. */
  height: number;
  radius: number;
  dispose(): void;
}

/** Normal-size multiplier per species; bosses tower over the player. */
const SIZE: Record<SpeciesId, number> = {
  horned_beast: 1.05, winged_stalker: 1.05, stone_golem: 1, floating_sentinel: 1, crystal_wolf: 1.1, ice_wraith: 1.05,
  antlered_guardian: 1.4, golem_colossus: 2.2, frost_drake: 1.5,
};
/** Torso centre above the ground before scaling. */
const STAND: Record<SpeciesId, number> = {
  horned_beast: 0.9, winged_stalker: 0.8, stone_golem: 1.4, floating_sentinel: 0.9, crystal_wolf: 0.9, ice_wraith: 1.15,
  antlered_guardian: 1.86, golem_colossus: 1.4, frost_drake: 1.38,
};

let outlineMaterial: MeshBasicMaterial | null = null;
let outlineUsers = 0;

function outline(): MeshBasicMaterial {
  outlineUsers++;
  if (outlineMaterial) return outlineMaterial;
  outlineMaterial = new MeshBasicMaterial({ color: '#2A2140', side: BackSide });
  outlineMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec3 edge;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += edge;');
  };
  outlineMaterial.customProgramCacheKey = () => 'monster-outline';
  return outlineMaterial;
}

/** The world's toon material, plus per-vertex glow and per-monster hit flash and frost. */
function skin(uniforms: Rig['uniforms']): MeshToonMaterial {
  const material = toonMaterial({ vertexColors: true });
  const toon = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    toon.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `attribute float glow;\nvarying float vGlow;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    shader.fragmentShader = `uniform float uFlash;\nuniform float uFrost;\nvarying float vGlow;\n${shader.fragmentShader}`.replace(
      '#include <opaque_fragment>',
      `outgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.35, vGlow);
       outgoingLight = mix(outgoingLight, vec3(0.45, 0.72, 0.95), uFrost * 0.55);
       outgoingLight = mix(outgoingLight, vec3(1.0, 0.95, 0.85), uFlash);
       #include <opaque_fragment>`,
    );
  };
  material.customProgramCacheKey = () => 'monster-skin';
  return material;
}

export function buildMonster(blueprint: MonsterBlueprint): Rig {
  const species = blueprint.torso as SpeciesId;
  const size = SIZE[species] * (1 + (random(blueprint.seed ^ 0x51ab)() - 0.5) * 0.08);
  const colors = palette(blueprint.element, species, (random(blueprint.seed ^ 0x77)() - 0.5) * 2);
  const thickness = SPECIES[species].boss ? 0.045 : 0.028;
  const bones: RigBone[] = [];
  const parts: RigPart[] = [];

  const addBone = (parent: Bone | null, at: Vector3, anim: Anim | null, side: number, geometry: BufferGeometry | null) => {
    const bone = new Bone();
    bone.position.copy(at);
    parent?.add(bone);
    const rig: RigBone = { bone, rest: at.clone(), anim, side, phase: bones.length * 0.9, geometry };
    bones.push(rig);
    return rig;
  };

  const ground = addBone(null, new Vector3(), null, 1, null);
  const height = STAND[species] * size;

  /** Adds one instance of a part to `parentBone` at `at`. */
  const attach = (
    model: Model, spec: SubPartSpec, id: string, parent: RigPart | null, parentBone: Bone, at: Vector3,
    scale: number, mirror: boolean,
  ): { part: RigPart; model: Model; scale: number } => {
    const own: RigBone[] = [];
    model.bones.forEach((def, i) => {
      const shapes = def.shapes.map((s) => scaleShape(s, scale, mirror));
      const offset = new Vector3(mirror ? -def.at[0] : def.at[0], def.at[1], def.at[2]).multiplyScalar(scale);
      if (i === 0) offset.add(at);
      const from = def.parent < 0 ? parentBone : own[def.parent].bone;
      let anim: Anim | null = def.anim ?? (i === 0 ? spec.motion : null);
      if (anim === 'leg' && spec.motion) anim = spec.motion;
      own.push(addBone(from, offset, anim, mirror ? -1 : 1, shapes.length ? toGeometry(shapes, thickness) : null));
    });
    const point = (v: V3) => new Vector3(mirror ? -v[0] : v[0], v[1], v[2]).multiplyScalar(scale);
    const part: RigPart = {
      id, spec, parent, children: [], bones: own, broken: false, hp: spec.breakHp,
      hits: model.hits.map((h: HitDef) => ({ bone: own[h.bone].bone, a: point(h.a), b: point(h.b), r: h.r * scale })),
    };
    parent?.children.push(part);
    parts.push(part);
    return { part, model, scale };
  };

  const torsoSpec: SubPartSpec = {
    id: 'torso', kind: species, socket: 'root', mirrorX: false, scale: 1, isWeakPoint: false, breakHp: null, motion: 'breathe',
  };
  const torso = attach(partModel(species, species, colors), torsoSpec, 'torso', null, ground.bone,
    new Vector3(0, height, 0), size, false);
  const body = torso.part.bones[0];

  const place = (spec: SubPartSpec, host: ReturnType<typeof attach>, hostMirror: boolean, prefix: string) => {
    const socket = host.model.sockets?.[spec.socket];
    if (!socket) throw new Error(`${species}: no socket ${spec.socket} for ${spec.id}`);
    const model = partModel(spec.kind, species, colors);
    const legged = spec.kind.includes('leg');
    return (spec.mirrorX ? [false, true] : [false]).map((mirror) => {
      // Parts on a left-hand socket mirror themselves; children inherit their host's side.
      const left = !spec.mirrorX && !hostMirror && socket[0] < 0;
      const flip = mirror !== (hostMirror || left);
      const at = new Vector3(left || !flip ? socket[0] : -socket[0], socket[1], socket[2]).multiplyScalar(host.scale);
      let parentBone = host.part.bones[0].bone;
      // The fist is at the far end of a two-segment arm and rides on the forearm.
      if (spec.socket === 'fist') {
        const forearm = host.part.bones[1];
        at.sub(forearm.rest);
        parentBone = forearm.bone;
      }
      if (legged) {
        parentBone = ground.bone;
        at.add(body.rest);
      }
      const id = `${prefix}${spec.id}${spec.mirrorX ? (mirror ? '_L' : '_R') : ''}`;
      // Legs take whatever length puts the foot on the ground.
      const scale = legged ? at.y / legLength(model) : host.scale * spec.scale;
      return { ...attach(model, spec, id, host.part, parentBone, at, scale, flip), flip };
    });
  };

  for (const node of blueprint.parts as BodyPartNode[]) {
    for (const host of place(node, torso, false, '')) {
      for (const child of node.children) place(child, host, host.flip, `${host.part.id}/`);
    }
  }

  // Merge every bone's vertices into one skinned geometry, in the bind pose.
  ground.bone.updateMatrixWorld(true);
  const pieces: BufferGeometry[] = [];
  bones.forEach((rig, index) => {
    if (!rig.geometry) return;
    const piece = rig.geometry.clone().applyMatrix4(rig.bone.matrixWorld);
    const count = piece.getAttribute('position').count;
    const skinIndex = new Uint16Array(count * 4);
    const skinWeight = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      skinIndex[i * 4] = index;
      skinWeight[i * 4] = 1;
    }
    piece.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
    piece.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
    pieces.push(piece);
  });
  const geometry = mergeGeometries(pieces)!;
  for (const piece of pieces) piece.dispose();

  const uniforms = { uFlash: { value: 0 }, uFrost: { value: 0 } };
  const mesh = new SkinnedMesh(geometry, skin(uniforms));
  const skeleton = new Skeleton(bones.map((b) => b.bone));
  const identity = new Matrix4();
  mesh.add(ground.bone);
  mesh.bind(skeleton, identity);
  const hull = new SkinnedMesh(geometry, outline());
  hull.bind(skeleton, identity);
  mesh.add(hull);
  mesh.castShadow = mesh.receiveShadow = true;

  geometry.computeBoundingSphere();
  const radius = geometry.boundingSphere!.radius;
  // Generous and fixed, so animation never culls a visible monster and three never recomputes it.
  mesh.boundingSphere = new Sphere(new Vector3(0, height, 0), radius * 1.5 + 1);
  hull.boundingSphere = mesh.boundingSphere;

  return {
    mesh, body, bones, parts, uniforms, height, radius,
    dispose() {
      geometry.dispose();
      for (const b of bones) b.geometry?.dispose();
      mesh.material.dispose();
      skeleton.dispose();
      if (--outlineUsers === 0) {
        outlineMaterial?.dispose();
        outlineMaterial = null;
      }
    },
  };
}

/** Distance from the hip to the sole. */
function legLength(model: Model): number {
  let lowest = 0;
  for (const def of model.bones) {
    const base = def.parent < 0 ? 0 : model.bones[def.parent].at[1] + def.at[1];
    for (const shape of def.shapes) {
      for (let i = 1; i < shape.positions.length; i += 3) lowest = Math.min(lowest, base + shape.positions[i]);
    }
  }
  return -lowest;
}
