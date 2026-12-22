/** The shape of every torso and body part. +z is the front, +y is up. */
import { Color } from 'three';
import { ELEMENTS, type ElementId } from '../config/elements';
import { ball, membrane, type Shape, tube, type V3 } from './shapes';

export type Anim = 'breathe' | 'swing' | 'float_orbit' | 'flap' | 'wag' | 'leg' | 'knee' | 'elbow' | 'wingtip';

export interface BoneDef { parent: number; at: V3; shapes: Shape[]; anim?: Anim }
export interface HitDef { bone: number; a: V3; b: V3; r: number }
export interface Model {
  /** bones[0] is the root of the part, placed on its socket. */
  bones: BoneDef[];
  hits: HitDef[];
  sockets?: Record<string, V3>;
}

export interface Palette {
  hide: Color; dark: Color; accent: Color; light: Color; bone: Color; core: Color; eye: Color;
}

/** Each species tints its element towards a material: fur, stone, frost. */
const HIDES: Record<string, [string, number]> = {
  horned_beast: ['#B98F6A', 0.45], winged_stalker: ['#E8DCC4', 0.3], stone_golem: ['#A49C8E', 0.65],
  floating_sentinel: ['#C9BEA6', 0.6], crystal_wolf: ['#DCE8F4', 0.55], ice_wraith: ['#54688E', 0.55],
  antlered_guardian: ['#E9DFC8', 0.55], golem_colossus: ['#948B7E', 0.65], frost_drake: ['#A9C6E4', 0.45],
};

export function palette(element: ElementId, species: string, shade: number): Palette {
  const e = ELEMENTS[element];
  const [material, mix] = HIDES[species];
  const hide = new Color(e.primary).lerp(new Color(material), mix).offsetHSL(0, 0, shade * 0.04);
  return {
    hide,
    dark: new Color(e.edge),
    accent: new Color(e.primary),
    light: hide.clone().lerp(new Color('#FFF6E4'), 0.45),
    bone: new Color('#F1E6CD').lerp(new Color(e.circle), 0.12),
    core: new Color(e.circle).lerp(new Color(e.core), 0.35),
    eye: new Color(e.core),
  };
}

const hit = (bone: number, a: V3, b: V3, r: number): HitDef => ({ bone, a, b, r });
const one = (shapes: Shape[], hits: HitDef[], sockets?: Record<string, V3>): Model =>
  ({ bones: [{ parent: -1, at: [0, 0, 0], shapes }], hits, sockets });

/** A pair of slanted glowing eyes in dark sockets, under a brow. */
function eyes(p: Palette, x: number, y: number, z: number, s: number): Shape[] {
  return [-1, 1].flatMap((side) => [
    ball([side * x, y, z - s * 0.5], [s * 1.5, s * 1.05, s * 0.8], p.dark),
    tube([[side * (x - s), y - s * 0.3, z + s * 0.25], [side * x, y, z + s * 0.45], [side * (x + s * 1.1), y + s * 0.55, z]],
      [0, s * 0.62, 0], p.eye, { sides: 4, flat: 0.45, face: [0, 0, 1], glow: 1 }),
    tube([[side * (x - s * 1.4), y + s * 0.45, z + s * 0.3], [side * (x + s * 1.6), y + s * 1.5, z - s * 0.4]],
      [s * 0.55, s * 0.25], p.dark, { sides: 4 }),
  ]);
}

function torso(species: string, p: Palette): Model {
  const dark = p.dark;
  switch (species) {
    case 'horned_beast':
      return one([
        tube([[0, -0.12, -0.85], [0, 0, -0.55], [0, 0.02, -0.05], [0, 0.16, 0.38], [0, 0.04, 0.68]],
          [0.2, 0.38, 0.4, 0.58, 0.34], p.hide, { sides: 8 }),
        tube([[0, -0.3, -0.45], [0, -0.36, 0.1], [0, -0.25, 0.55]], [0.14, 0.3, 0.16], p.light),
        ...[-1, 1].map((s) => tube([[s * 0.38, 0.5, 0.45], [s * 0.53, 0.12, 0.4], [s * 0.4, -0.22, 0.32]],
          [0.1, 0.22, 0.02], p.accent, { flat: 0.35, face: [s, 0, 0], tip: dark })),
        ...[-1, 1].map((s) => tube([[s * 0.34, 0.32, -0.4], [s * 0.42, 0.04, -0.5], [s * 0.3, -0.2, -0.55]],
          [0.08, 0.17, 0.02], p.accent, { flat: 0.35, face: [s, 0, 0], tip: dark })),
      ], [hit(0, [0, 0.02, -0.55], [0, 0.12, 0.35], 0.47)], {
        head: [0, 0.34, 0.82], chest: [0, -0.17, 0.82], leg_front: [0.34, -0.1, 0.4], leg_back: [0.3, -0.12, -0.52],
        back: [0, 0.5, 0], tail: [0, 0, -0.85], side_R: [0.45, 0.25, -0.15], side_L: [-0.45, 0.25, -0.15],
      });
    case 'winged_stalker':
      return one([
        tube([[0, -0.2, -0.55], [0, -0.05, -0.2], [0, 0.08, 0.2], [0, 0.22, 0.42]], [0.07, 0.28, 0.34, 0.2], p.hide, { sides: 7 }),
        tube([[0, -0.24, -0.28], [0, -0.22, 0.2], [0, -0.02, 0.42]], [0.04, 0.22, 0.1], p.light),
        tube([[0, 0.2, 0.3], [0, 0.45, 0.48], [0, 0.6, 0.52]], [0.17, 0.11, 0.1], p.hide),
        tube([[0, 0.34, 0.15], [0, 0.3, -0.2], [0, 0.2, -0.55]], [0.13, 0.17, 0], dark, { flat: 0.3 }),
      ], [hit(0, [0, -0.08, -0.3], [0, 0.12, 0.22], 0.31)], {
        head: [0, 0.66, 0.55], chest: [0, -0.02, 0.5], wing: [0.24, 0.16, 0.05], leg: [0.16, -0.24, -0.05],
        tail: [0, -0.18, -0.5], side_R: [0.3, 0.15, -0.2], side_L: [-0.3, 0.15, -0.2],
      });
    case 'stone_golem':
    case 'golem_colossus':
      return one([
        ball([0, 0.3, -0.04], [0.74, 0.55, 0.48], p.hide, { jitter: 0.16 }),
        ball([0, -0.28, 0], [0.4, 0.3, 0.32], dark, { jitter: 0.14 }),
        ball([0, -0.55, 0], [0.52, 0.24, 0.38], p.hide, { jitter: 0.16 }),
        ...[-1, 1].map((s) => ball([s * 0.35, 0.45, 0.3], [0.34, 0.27, 0.22], p.light, { jitter: 0.14 })),
        ...[-1, 1].map((s) => tube([[s * 0.06, -0.02, 0.45], [s * 0.3, 0.14, 0.47], [s * 0.52, 0.08, 0.37]], [0.02, 0.026, 0],
          p.accent, { sides: 4, glow: 0.8 })),
      ], [hit(0, [0, 0.2, -0.05], [0, 0.45, -0.05], 0.54), hit(0, [0, -0.5, 0], [0, -0.2, 0], 0.34)], {
        head: [0, 0.82, 0.2], chest: [0, 0.14, 0.5], arm: [0.82, 0.52, 0], arm_R: [0.9, 0.55, 0], arm_L: [-0.82, 0.52, 0],
        leg: [0.34, -0.55, 0], pauldron: [0.7, 0.78, -0.02], back: [0, 0.6, -0.38],
        side_R: [0.35, 0.8, -0.2], side_L: [-0.35, 0.8, -0.2],
      });
    case 'floating_sentinel':
      return one([
        ball([0, 0, 0], [0.34, 0.34, 0.34], dark, { detail: 0 }),
        // Armour petals that leave the front open around the eye.
        ...[0.35, 1.2, 1.94, 3.14, 4.34, 5.08, 5.93].map((t) => {
          const [s, c] = [Math.sin(t), Math.cos(t)];
          return tube([[s * 0.16, c * 0.16, -0.46], [s * 0.45, c * 0.45, -0.12], [s * 0.44, c * 0.44, 0.22], [s * 0.3, c * 0.3, 0.46]],
            [0.05, 0.2, 0.15, 0], p.hide, { flat: 0.4, face: [s, c, 0], tip: p.light });
        }),
      ], [hit(0, [0, 0, -0.1], [0, 0, 0], 0.42)], {
        chest: [0, 0, 0.3], halo: [0, 0.68, -0.1], orbit: [0.85, 0.05, 0], orbit_low: [0.55, -0.5, -0.2],
        tail: [0, -0.45, 0], side_R: [0.55, 0.5, 0], side_L: [-0.55, 0.5, 0],
      });
    case 'crystal_wolf':
      return one([
        tube([[0, 0.06, -0.62], [0, 0, -0.35], [0, -0.02, 0], [0, 0.04, 0.3], [0, 0.12, 0.52]],
          [0.16, 0.25, 0.21, 0.36, 0.22], p.hide, { sides: 8 }),
        tube([[0, 0.12, 0.42], [0, 0.36, 0.62], [0, 0.5, 0.72]], [0.22, 0.16, 0.14], p.hide),
        // Chest ruff: ragged locks either side of the core.
        ...[-1, 1].flatMap((s) => [0, 1, 2].map((i) => tube(
          [[s * 0.16, 0.34 - i * 0.14, 0.52], [s * (0.34 - i * 0.04), 0.14 - i * 0.14, 0.52], [s * 0.24, -0.1 - i * 0.12, 0.42]],
          [0.09, 0.07, 0], p.light, { flat: 0.5, face: [0, 0, 1] }))),
      ], [hit(0, [0, 0, -0.4], [0, 0.06, 0.28], 0.3)], {
        head: [0, 0.58, 0.82], chest: [0, -0.02, 0.62], leg_front: [0.23, -0.06, 0.32], leg_back: [0.2, 0, -0.42],
        back: [0, 0.3, 0.08], tail: [0, 0.08, -0.62], side_R: [0.27, 0.05, -0.35], side_L: [-0.27, 0.05, -0.35],
      });
    case 'ice_wraith':
      return one([
        tube([[0, -0.75, -0.06], [0, -0.3, 0], [0, 0.15, 0], [0, 0.45, 0]], [0.13, 0.2, 0.34, 0.2], p.hide, { sides: 8 }),
        tube([[0, 0.55, -0.04], [0, 0.4, 0.02], [0, 0.2, 0.02]], [0.18, 0.42, 0.33], dark, { sides: 8 }),
        ...[-1, 1].map((s) => tube([[s * 0.12, 0.3, 0.33], [s * 0.2, -0.2, 0.24], [s * 0.27, -0.85, 0.12]],
          [0.05, 0.09, 0], p.light, { flat: 0.3, face: [0, 0, 1] })),
      ], [hit(0, [0, -0.3, 0], [0, 0.28, 0], 0.3)], {
        head: [0, 0.74, 0.04], chest: [0, 0.1, 0.38], arm: [0.42, 0.36, 0.02], pauldron: [0.34, 0.5, -0.02],
        tail: [0, -0.45, 0], side_R: [0.25, 0.3, -0.25], side_L: [-0.25, 0.3, -0.25],
      });
    case 'antlered_guardian':
      return one([
        tube([[0, 0, -1.3], [0, 0.04, -0.85], [0, -0.02, -0.05], [0, 0.24, 0.6], [0, 0.2, 1.05]],
          [0.28, 0.55, 0.46, 0.76, 0.42], p.hide, { sides: 8 }),
        tube([[0, 0.3, 0.8], [0, 0.95, 1.2], [0, 1.45, 1.35]], [0.48, 0.3, 0.24], p.hide, { sides: 8 }),
        ...[-1, 1].flatMap((s) => [0, 1].map((i) => tube(
          [[s * 0.55, 0.65 - i * 0.2, 0.55 - i * 0.7], [s * 0.76, 0.2 - i * 0.15, 0.45 - i * 0.7], [s * 0.52, -0.35, 0.2 - i * 0.7]],
          [0.14, 0.3 - i * 0.08, 0], i ? p.accent : dark, { flat: 0.3, face: [s, 0, 0] }))),
      ], [hit(0, [0, 0, -0.9], [0, 0.18, 0.55], 0.65), hit(0, [0, 0.5, 0.95], [0, 1.35, 1.32], 0.27)], {
        head: [0, 1.66, 1.5], chest: [0, 0.05, 1.33], leg_front: [0.5, -0.1, 0.65], leg_back: [0.42, -0.05, -0.85],
        back: [0, 0.8, 0.4], halo: [0, 1.75, 0.65], tail: [0, 0.1, -1.3], side_R: [0.55, 0.45, -0.5], side_L: [-0.55, 0.45, -0.5],
      });
    case 'frost_drake':
      return one([
        tube([[0, -0.1, -1.25], [0, 0, -0.7], [0, 0, 0], [0, 0.2, 0.6], [0, 0.2, 1]], [0.3, 0.55, 0.55, 0.72, 0.42], p.hide, { sides: 8 }),
        tube([[0, 0.35, 0.75], [0, 0.95, 1.2], [0, 1.5, 1.35], [0, 1.75, 1.65]], [0.46, 0.3, 0.24, 0.22], p.hide, { sides: 8 }),
        // Belly scutes.
        ...[0, 1, 2, 3, 4].map((i) => tube([[-0.3, -0.42 + i * i * 0.012, -0.6 + i * 0.36], [0, -0.55 + i * i * 0.02, -0.55 + i * 0.36],
          [0.3, -0.42 + i * i * 0.012, -0.6 + i * 0.36]], [0.03, 0.16, 0.03], p.light, { flat: 0.45 })),
      ], [hit(0, [0, 0, -0.8], [0, 0.15, 0.55], 0.62), hit(0, [0, 0.55, 0.95], [0, 1.6, 1.45], 0.28)], {
        head: [0, 1.85, 1.8], chest: [0, 0.06, 1.3], wing: [0.5, 0.5, 0.1], leg_front: [0.55, -0.15, 0.55],
        leg_back: [0.5, -0.15, -0.7], back: [0, 0.68, 0], tail: [0, -0.08, -1.2], side_R: [0.6, 0.3, -0.45], side_L: [-0.6, 0.3, -0.45],
      });
    default:
      throw new Error(`unknown torso ${species}`);
  }
}

/** A leg from hip to ground. `knee` bends the joint forwards or back. */
function leg(p: Palette, length: number, thick: number, knee: number, foot: 'hoof' | 'paw'): Model {
  const half = length / 2;
  const shin: V3 = [0, -half, -knee];
  const toes: Shape[] = foot === 'hoof'
    ? [tube([[0, -half + 0.16, knee * 0.9], [0, -half, knee + 0.05]], [thick * 0.6, thick * 0.95], p.dark, { sides: 7 })]
    : [ball([0, -half + 0.07, knee + 0.07], [thick * 0.9, 0.08, thick * 1.25], p.hide),
      ...[-1, 0, 1].map((i) => tube([[i * thick * 0.5, -half + 0.07, knee + thick], [i * thick * 0.65, -half + 0.01, knee + thick * 1.9]],
        [0.04, 0], p.bone, { sides: 4 }))];
  return {
    bones: [
      {
        parent: -1, at: [0, 0, 0], anim: 'leg',
        shapes: [tube([[0, 0.12, 0], [0, -half * 0.45, -knee * 0.35], [0, -half, -knee]], [thick * 1.5, thick * 1.15, thick * 0.6], p.hide)],
      },
      {
        parent: 0, at: shin, anim: 'knee',
        shapes: [
          tube([[0, 0.03, 0], [0, -half * 0.6, knee * 0.7], [0, -half + 0.08, knee]], [thick * 0.72, thick * 0.55, thick * 0.6], p.dark),
          tube([[0, 0.14, knee * 0.2 + thick * 0.55], [0, -0.02, thick * 0.75], [0, -0.2, thick * 0.5]], [0, thick * 0.5, 0], p.light,
            { sides: 4, flat: 0.5, face: [0, 0, 1] }),
          ...toes,
        ],
      },
    ],
    hits: [hit(0, [0, -0.05, 0], shin, thick * 1.1), hit(1, [0, 0, 0], [0, -half + 0.08, knee], thick * 0.85)],
  };
}

/** Chain of tapering segments, each wagging after the one before it. */
function tail(p: Palette, points: V3[], radii: number[], ends: Shape[], endRadius: number): Model {
  const bones: BoneDef[] = [];
  const hits: HitDef[] = [];
  let at: V3 = [0, 0, 0];
  for (let i = 0; i < points.length - 1; i++) {
    const d: V3 = [points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1], points[i + 1][2] - points[i][2]];
    bones.push({ parent: i - 1, at, anim: 'wag', shapes: [tube([[0, 0, 0], d], [radii[i], radii[i + 1]], i % 2 ? p.dark : p.hide)] });
    hits.push(hit(i, [0, 0, 0], d, Math.max(0.08, radii[i])));
    at = d;
  }
  bones[bones.length - 1].shapes.push(...ends.map((s) => ({
    ...s, positions: s.positions.map((v, i) => v + at[i % 3]),
  })));
  hits.push(hit(bones.length - 1, at, at, endRadius));
  return { bones, hits };
}

const spike = (p: Palette, from: V3, to: V3, r: number, color = p.bone): Shape =>
  tube([from, to], [r, 0], color, { sides: 5, tip: p.accent });
const crystal = (p: Palette, from: V3, to: V3, r: number): Shape => tube(
  [from, [from[0] * 0.35 + to[0] * 0.65, from[1] * 0.35 + to[1] * 0.65, from[2] * 0.35 + to[2] * 0.65], to],
  [r * 0.55, r, 0], p.accent, { sides: 5, tip: p.eye, glow: 0.25 });

export function partModel(kind: string, species: string, p: Palette): Model {
  switch (kind) {
    case species:
      return torso(species, p);

    case 'core': {
      const ring = Array.from({ length: 7 }, (_, i): V3 => [Math.cos((i / 6) * Math.PI * 2) * 0.17, Math.sin((i / 6) * Math.PI * 2) * 0.17, 0]);
      return one([
        tube([[0, -0.15, 0.04], [0, 0, 0.08], [0, 0.15, 0.04]], [0, 0.11, 0], p.core, { sides: 4, flat: 0.6, face: [0, 0, 1], glow: 1 }),
        tube(ring, ring.map(() => 0.04), p.dark, { sides: 5 }),
      ], [hit(0, [0, -0.05, 0.05], [0, 0.05, 0.05], 0.16)]);
    }
    case 'beast_head':
      return one([
        tube([[0, 0.06, -0.3], [0, 0.04, 0.05], [0, -0.12, 0.3], [0, -0.17, 0.47]], [0.26, 0.29, 0.17, 0.13], p.hide, { sides: 7 }),
        tube([[0, 0.3, -0.2], [0, 0.27, 0.1], [0, 0.02, 0.32]], [0.1, 0.19, 0.04], p.dark, { flat: 0.45 }),
        ball([0, -0.16, 0.48], [0.15, 0.1, 0.07], p.dark),
        tube([[0, -0.19, -0.02], [0, -0.3, 0.2], [0, -0.28, 0.4]], [0.16, 0.12, 0.08], p.light, { flat: 0.6 }),
        ...[-1, 1].map((s) => spike(p, [s * 0.12, -0.28, 0.36], [s * 0.22, -0.02, 0.52], 0.045)),
        ...[-1, 1].map((s) => tube([[s * 0.24, 0.12, -0.12], [s * 0.42, 0.14, -0.2], [s * 0.54, 0.06, -0.26]], [0.07, 0.09, 0], p.hide,
          { flat: 0.35 })),
        ...eyes(p, 0.17, 0.08, 0.27, 0.07),
      ], [hit(0, [0, 0.03, -0.08], [0, -0.12, 0.34], 0.23)], { horn: [0.2, 0.22, -0.02] });
    case 'bull_horn':
      return one([
        tube([[0, 0, 0], [0.3, 0.1, -0.02], [0.48, 0.36, 0.1], [0.42, 0.62, 0.34]], [0.11, 0.095, 0.065, 0], p.bone, { tip: p.dark }),
        tube([[0.03, 0.01, 0], [0.13, 0.04, 0]], [0.135, 0.12], p.dark, { sides: 7 }),
      ], [hit(0, [0.05, 0.02, 0], [0.45, 0.34, 0.1], 0.11), hit(0, [0.45, 0.34, 0.1], [0.42, 0.58, 0.3], 0.07)]);
    case 'leg_thick':
      return leg(p, 0.82, 0.15, 0.08, 'hoof');
    case 'leg_lean':
      return leg(p, 0.86, 0.095, 0.07, 'paw');
    case 'leg_long':
      return leg(p, 1.8, 0.17, 0.12, 'hoof');
    case 'leg_hock':
      // Matches the foreleg height once scaled; the joint points backwards.
      return leg(p, 0.8, 0.12, -0.17, species === 'crystal_wolf' || species === 'frost_drake' ? 'paw' : 'hoof');
    case 'golem_leg':
      return {
        bones: [{
          parent: -1, at: [0, 0, 0], anim: 'leg',
          shapes: [
            ball([0, -0.18, 0], [0.24, 0.3, 0.26], p.hide, { jitter: 0.16 }),
            ball([0, -0.45, 0.04], [0.19, 0.2, 0.2], p.dark, { jitter: 0.1 }),
            ball([0, -0.72, 0.08], [0.3, 0.23, 0.36], p.hide, { jitter: 0.14 }),
            ball([0, -0.45, 0.22], [0.13, 0.14, 0.09], p.light, { jitter: 0.2 }),
          ],
        }],
        hits: [hit(0, [0, -0.1, 0], [0, -0.75, 0.06], 0.25)],
      };
    case 'golem_arm':
      // Built for the right side; the left one mirrors itself.
      return {
        bones: [
          {
            parent: -1, at: [0, 0, 0],
            shapes: [ball([0.06, -0.1, 0], [0.25, 0.32, 0.25], p.hide, { jitter: 0.18 }),
              ball([0.12, -0.45, 0], [0.14, 0.2, 0.14], p.dark, { jitter: 0.1 })],
          },
          {
            parent: 0, at: [0.14, -0.55, 0], anim: 'elbow',
            shapes: [
              ball([0.02, -0.28, 0.06], [0.27, 0.36, 0.28], p.hide, { jitter: 0.18 }),
              ball([0.04, -0.66, 0.13], [0.35, 0.3, 0.36], p.light, { jitter: 0.2 }),
              tube([[-0.2, -0.24, 0.3], [0.04, -0.2, 0.36], [0.27, -0.26, 0.28]], [0.02, 0.03, 0], p.accent, { sides: 4, glow: 0.8 }),
              ...[-1, 0, 1].map((i) => ball([0.04 + i * 0.19, -0.75, 0.42], [0.1, 0.12, 0.1], p.dark, { jitter: 0.1 })),
            ],
          },
        ],
        hits: [hit(0, [0.04, -0.05, 0], [0.14, -0.5, 0], 0.24), hit(1, [0, -0.15, 0.05], [0.04, -0.66, 0.13], 0.32)],
        sockets: { fist: [0.42, -1.18, 0.12] },
      };
    case 'knuckle':
      return one([-1, 0, 1].map((i) => crystal(p, [0, 0, i * 0.14], [0.24, 0.08 - Math.abs(i) * 0.08, i * 0.24], 0.09)),
        [hit(0, [0.02, 0, -0.1], [0.02, 0, 0.1], 0.12)]);
    case 'golem_head':
      return one([
        ball([0, 0.05, 0], [0.3, 0.27, 0.29], p.hide, { jitter: 0.12 }),
        tube([[-0.34, 0.2, 0.05], [0, 0.22, 0.3], [0.34, 0.2, 0.05]], [0.07, 0.11, 0.07], p.light, { sides: 5, flat: 0.55 }),
        tube([[-0.23, 0.07, 0.22], [0, 0.07, 0.3], [0.23, 0.07, 0.22]], [0.06, 0.085, 0.06], p.dark, { sides: 6 }),
        ...[-1, 1].map((s) => ball([s * 0.11, 0.07, 0.35], [0.075, 0.042, 0.035], p.eye, { detail: 0, glow: 1 })),
        ball([0, -0.14, 0.14], [0.22, 0.1, 0.16], p.dark, { jitter: 0.14 }),
      ], [hit(0, [0, 0, 0], [0, 0.08, 0.05], 0.29)]);
    case 'boulder':
      return one([
        ball([0.05, 0, 0], [0.34, 0.24, 0.34], p.light, { jitter: 0.22 }),
        ball([0.1, 0.13, -0.04], [0.23, 0.13, 0.25], p.accent.clone().lerp(p.hide, 0.55), { jitter: 0.24 }),
        crystal(p, [0.08, 0.1, 0], [0.3, 0.52, -0.1], 0.09),
      ], [hit(0, [0, 0, 0], [0.12, 0.05, 0], 0.27)]);
    case 'shard_cluster':
      return one([
        crystal(p, [0, -0.06, 0], [0.04, 0.55, -0.22], 0.13),
        crystal(p, [-0.1, -0.06, 0], [-0.33, 0.34, -0.14], 0.09),
        crystal(p, [0.1, -0.06, 0.02], [0.34, 0.28, -0.06], 0.08),
      ], [hit(0, [0, 0, -0.03], [0, 0.36, -0.14], 0.17)]);
    case 'spikes':
      return one([
        spike(p, [0, -0.08, 0], [0, 0.34, -0.14], 0.09),
        spike(p, [0, -0.08, -0.14], [0, 0.22, -0.34], 0.07),
        spike(p, [0, -0.08, 0.13], [0, 0.22, 0.06], 0.065),
      ], [hit(0, [0, 0, 0], [0, 0.2, -0.08], 0.13)]);
    case 'back_plates': {
      // Overlapping shields, largest over the shoulders.
      const plates = [[0.02, 0.36, 0.4], [-0.12, 0.02, 0.36], [-0.14, -0.33, 0.28]];
      return one(plates.flatMap(([y, z, w]) => [
        tube([[-w, y - 0.2, z], [-w * 0.55, y + 0.02, z], [0, y + 0.09, z - 0.02], [w * 0.55, y + 0.02, z], [w, y - 0.2, z]],
          [0.02, 0.16, 0.2, 0.16, 0.02], p.dark, { flat: 0.3 }),
        spike(p, [0, y + 0.06, z], [0, y + 0.34, z - 0.22], 0.075),
      ]), [hit(0, [0, -0.02, -0.3], [0, 0.08, 0.35], 0.24)]);
    }
    case 'tail_tuft':
      return tail(p, [[0, 0, 0], [0, -0.04, -0.3], [0, -0.2, -0.54]], [0.09, 0.065, 0.045],
        [tube([[0, 0.02, 0], [0, -0.12, -0.14], [0, -0.3, -0.2]], [0.03, 0.14, 0], p.accent, { sides: 5, tip: p.eye })], 0.12);
    case 'tail_brush':
      return tail(p, [[0, 0, 0], [0, 0.02, -0.26], [0, 0.14, -0.5]], [0.11, 0.15, 0.13],
        [tube([[0, 0, 0], [0, 0.16, -0.18], [0, 0.38, -0.28]], [0.13, 0.13, 0], p.light, { sides: 6, tip: p.accent })], 0.14);
    case 'tail_stinger':
      return tail(p, [[0, 0, 0], [0, -0.06, -0.3], [0, -0.1, -0.58], [0, -0.04, -0.84]], [0.13, 0.095, 0.07, 0.05],
        [tube([[0, 0, 0.02], [0, 0.04, -0.14], [0, 0.18, -0.3]], [0.05, 0.1, 0], p.accent, { sides: 4, flat: 0.45, face: [1, 0, 0], tip: p.eye }),
          spike(p, [0, 0, -0.04], [0, -0.14, -0.24], 0.05)], 0.11);
    case 'bird_head':
      return one([
        tube([[0, 0.02, -0.14], [0, 0.03, 0.03], [0, 0, 0.16]], [0.1, 0.19, 0.13], p.hide, { sides: 7 }),
        tube([[0, 0.02, 0.13], [0, -0.01, 0.34], [0, -0.16, 0.45]], [0.1, 0.065, 0], p.bone, { sides: 4, tip: p.dark }),
        tube([[0, -0.08, 0.1], [0, -0.14, 0.3]], [0.06, 0], p.dark, { sides: 4 }),
        ...eyes(p, 0.11, 0.05, 0.14, 0.048),
      ], [hit(0, [0, 0.02, -0.02], [0, -0.03, 0.25], 0.16)], { crest: [0, 0.14, -0.04] });
    case 'crest':
      return one([0, 1, 2].map((i) => tube(
        [[0, -0.02, 0.05 - i * 0.08], [0, 0.18 - i * 0.02, -0.08 - i * 0.12], [0, 0.26 - i * 0.04, -0.3 - i * 0.14]],
        [0.03, 0.065, 0], p.accent, { flat: 0.3, face: [1, 0, 0], tip: p.eye })), [hit(0, [0, 0.08, -0.08], [0, 0.18, -0.24], 0.07)]);
    case 'wing': {
      const membraneColor = p.accent.clone().lerp(p.hide, 0.25);
      return {
        bones: [
          {
            parent: -1, at: [0, 0, 0],
            shapes: [
              tube([[0, 0, 0], [0.32, 0.22, 0.04], [0.62, 0.32, 0]], [0.09, 0.065, 0.05], p.dark),
              membrane([[0.02, -0.02, -0.02], [0.62, 0.32, -0.01], [0.62, -0.12, -0.14], [0.4, -0.04, -0.14], [0.26, -0.3, -0.16],
                [0.06, -0.18, -0.08]], membraneColor),
              spike(p, [0.6, 0.3, 0.02], [0.66, 0.52, 0.1], 0.045),
            ],
          },
          {
            parent: 0, at: [0.62, 0.32, 0], anim: 'wingtip',
            shapes: [
              tube([[0, 0, 0], [0.36, -0.02, -0.04], [0.78, -0.26, -0.14]], [0.055, 0.035, 0], p.dark),
              tube([[0, 0, 0], [0.34, -0.3, -0.12], [0.44, -0.62, -0.18]], [0.035, 0.022, 0], p.dark),
              membrane([[0, 0, -0.02], [0.36, -0.02, -0.06], [0.78, -0.26, -0.14], [0.48, -0.28, -0.14], [0.44, -0.62, -0.18],
                [0.2, -0.38, -0.14], [0, -0.44, -0.15]], membraneColor),
            ],
          },
        ],
        hits: [hit(0, [0.1, 0, -0.04], [0.56, 0.18, -0.04], 0.17), hit(1, [0.05, -0.18, -0.1], [0.45, -0.22, -0.12], 0.19)],
      };
    }
    case 'talon':
      return one([
        tube([[0, 0.08, 0], [0.01, -0.18, -0.08], [0.01, -0.38, 0.02]], [0.11, 0.055, 0.04], p.dark),
        ...[-1, 0, 1].map((i) => tube([[0.01, -0.38, 0.02], [i * 0.09, -0.44, 0.14], [i * 0.1, -0.56, 0.14]], [0.035, 0.025, 0], p.bone,
          { sides: 4 })),
      ], [hit(0, [0, -0.05, -0.03], [0, -0.45, 0.06], 0.1)]);
    case 'sentinel_eye':
      return one([
        ball([0, 0, 0.02], [0.27, 0.27, 0.17], p.bone),
        ball([0, 0, 0.17], [0.16, 0.16, 0.06], p.core, { glow: 1 }),
        tube([[0, -0.13, 0.215], [0, 0, 0.245], [0, 0.13, 0.215]], [0, 0.038, 0], p.dark, { sides: 4, flat: 0.5, face: [0, 0, 1] }),
        tube([[-0.34, 0.14, 0.1], [0, 0.3, 0.2], [0.34, 0.14, 0.1]], [0, 0.09, 0], p.dark, { flat: 0.5 }),
        tube([[-0.3, -0.16, 0.1], [0, -0.3, 0.18], [0.3, -0.16, 0.1]], [0, 0.06, 0], p.dark, { flat: 0.5 }),
      ], [hit(0, [0, 0, 0.1], [0, 0, 0.14], 0.22)]);
    case 'halo': {
      const around = Array.from({ length: 13 }, (_, i): V3 => [Math.cos((i / 12) * Math.PI * 2) * 0.42, Math.sin((i / 12) * Math.PI * 2) * 0.42, 0]);
      return one([
        tube(around, around.map(() => 0.035), p.accent, { sides: 4, glow: 0.7 }),
        ...[0, 1, 2, 3, 4].map((i) => {
          const t = Math.PI / 2 + (i - 2) * 0.75;
          return spike(p, [Math.cos(t) * 0.43, Math.sin(t) * 0.43, 0], [Math.cos(t) * 0.7, Math.sin(t) * 0.7, 0], 0.05);
        }),
      ], [0, 1, 2, 3, 4, 5].map((i) => hit(0, around[i * 2], around[i * 2 + 2], 0.07)));
    }
    case 'orbit_blade':
      return one([
        tube([[0, 0.55, -0.02], [0.06, 0.15, 0], [0, -0.45, 0.04]], [0, 0.17, 0], p.hide, { sides: 4, flat: 0.35, face: [1, 0, 0], tip: p.dark }),
        tube([[0.08, 0.34, 0], [0.11, 0.1, 0.01], [0.07, -0.2, 0.02]], [0, 0.035, 0], p.core, { sides: 4, glow: 1 }),
      ], [hit(0, [0.03, 0.35, 0], [0.02, -0.25, 0.02], 0.12)]);
    case 'orbit_shard':
      return one([crystal(p, [0, -0.2, 0], [0, 0.26, 0], 0.11), spike(p, [0, -0.19, 0], [0, -0.32, 0], 0.06)],
        [hit(0, [0, -0.15, 0], [0, 0.15, 0], 0.12)]);
    case 'under_spike':
      return one([
        tube([[0, 0.12, 0], [0, -0.08, 0]], [0.2, 0.16], p.hide, { sides: 6 }),
        tube([[0, -0.08, 0], [0, -0.45, -0.02], [0, -0.78, 0.05]], [0.13, 0.07, 0], p.dark, { sides: 5, tip: p.accent }),
      ], [hit(0, [0, 0, 0], [0, -0.55, 0], 0.14)]);
    case 'wolf_head':
      return one([
        tube([[0, 0.04, -0.2], [0, 0.04, 0.02], [0, -0.05, 0.2], [0, -0.08, 0.43]], [0.16, 0.22, 0.11, 0.06], p.hide, { sides: 7 }),
        tube([[0, 0.21, -0.14], [0, 0.17, 0.1], [0, 0, 0.26]], [0.07, 0.12, 0.03], p.dark, { flat: 0.45 }),
        ball([0, -0.06, 0.44], [0.055, 0.045, 0.045], p.dark),
        tube([[0, -0.15, 0.02], [0, -0.19, 0.2], [0, -0.17, 0.37]], [0.11, 0.07, 0.03], p.light, { flat: 0.6 }),
        ...[-1, 1].flatMap((s) => [
          spike(p, [s * 0.05, -0.1, 0.34], [s * 0.06, -0.2, 0.37], 0.022),
          tube([[s * 0.15, -0.04, 0], [s * 0.3, -0.12, -0.08], [s * 0.36, -0.24, -0.2]], [0.09, 0.075, 0], p.light, { flat: 0.4 }),
        ]),
        ...eyes(p, 0.115, 0.07, 0.19, 0.052),
      ], [hit(0, [0, 0.02, -0.04], [0, -0.07, 0.32], 0.17)], { ear: [0.13, 0.17, -0.07] });
    case 'ear':
      return one([
        tube([[0, 0, 0], [0.05, 0.18, -0.05], [0.09, 0.4, -0.14]], [0.09, 0.07, 0], p.hide, { flat: 0.45, face: [0, 0, 1], tip: p.dark }),
        tube([[0.01, 0.05, 0.03], [0.05, 0.19, 0], [0.07, 0.3, -0.06]], [0.035, 0.035, 0], p.accent, { flat: 0.3, face: [0, 0, 1] }),
      ], [hit(0, [0.01, 0.03, -0.01], [0.07, 0.3, -0.1], 0.07)]);
    case 'crystal_mane':
      return one([
        ...[0, 1, 2, 3].map((i) => crystal(p, [0, -0.1, 0.16 - i * 0.17], [0, 0.4 - i * 0.07, -0.08 - i * 0.22], 0.11 - i * 0.015)),
        ...[-1, 1].flatMap((s) => [0, 1, 2].map((i) => crystal(p, [s * 0.1, -0.13, 0.1 - i * 0.2],
          [s * (0.32 - i * 0.05), 0.16 - i * 0.04, -0.1 - i * 0.24], 0.07))),
      ], [hit(0, [0, 0.02, -0.4], [0, 0.12, 0.08], 0.17)]);
    case 'hood':
      return one([
        tube([[0, -0.3, -0.02], [0, -0.04, -0.03], [0, 0.2, -0.05], [0, 0.34, -0.2], [0, 0.32, -0.42]], [0.2, 0.3, 0.24, 0.11, 0], p.hide,
          { sides: 8 }),
        ball([0, 0, 0.12], [0.2, 0.22, 0.17], p.dark),
        tube([[-0.22, -0.2, 0.14], [-0.25, 0.08, 0.2], [0, 0.27, 0.22], [0.25, 0.08, 0.2], [0.22, -0.2, 0.14]], [0.02, 0.055, 0.075, 0.055, 0.02],
          p.light, { sides: 5 }),
        ...[-1, 1].map((s) => tube([[s * 0.03, -0.01, 0.3], [s * 0.09, 0.015, 0.31], [s * 0.155, 0.065, 0.27]], [0, 0.038, 0], p.eye,
          { sides: 4, flat: 0.45, face: [0, 0, 1], glow: 1 })),
      ], [hit(0, [0, -0.02, 0], [0, 0.1, 0.02], 0.27)], { crown: [0, 0.26, -0.02] });
    case 'crown':
      return one([-2, -1, 0, 1, 2].map((i) => crystal(p, [i * 0.09, -0.02, 0.04 - Math.abs(i) * 0.03],
        [i * 0.19, 0.34 - Math.abs(i) * 0.08, -0.02 - Math.abs(i) * 0.04], 0.05)), [hit(0, [-0.14, 0.1, 0], [0.14, 0.1, 0], 0.09)]);
    case 'wraith_arm':
      return {
        bones: [
          { parent: -1, at: [0, 0, 0], shapes: [tube([[0, 0.02, 0], [0.16, -0.16, -0.02], [0.24, -0.38, 0]], [0.12, 0.09, 0.05], p.hide)] },
          {
            parent: 0, at: [0.24, -0.38, 0], anim: 'elbow',
            shapes: [
              tube([[0, 0, 0], [0.04, -0.14, 0.18], [0.03, -0.24, 0.38]], [0.06, 0.13, 0.045], p.light, { tip: p.dark }),
              ...[-1, 0, 1].map((i) => tube(
                [[0.03, -0.24, 0.38], [0.03 + i * 0.1, -0.33, 0.48], [0.03 + i * 0.13, -0.5, 0.47]], [0.035, 0.025, 0], p.accent,
                { sides: 4, tip: p.eye })),
            ],
          },
        ],
        hits: [hit(0, [0.02, -0.02, 0], [0.24, -0.38, 0], 0.1), hit(1, [0.02, -0.08, 0.1], [0.03, -0.35, 0.45], 0.12)],
      };
    case 'ice_shoulder':
      return one([crystal(p, [-0.06, -0.08, 0], [0.3, 0.3, -0.08], 0.12), crystal(p, [0, -0.08, 0.06], [0.3, 0.06, 0.06], 0.07),
        crystal(p, [-0.06, -0.06, -0.06], [0.1, 0.34, -0.18], 0.07)], [hit(0, [0, 0, 0], [0.18, 0.15, -0.04], 0.13)]);
    case 'tatters':
      return one(Array.from({ length: 9 }, (_, i) => {
        const t = (i / 9) * Math.PI * 2 + 0.35;
        const [s, c] = [Math.sin(t), Math.cos(t)];
        const drop = i % 2 ? 0.78 : 0.55;
        return tube([[s * 0.12, 0.12, c * 0.12], [s * 0.3, -drop * 0.5, c * 0.3], [s * 0.25, -drop, c * 0.25 - 0.06]],
          [0.09, 0.12, 0], i % 2 ? p.hide : p.dark, { flat: 0.3, face: [s, 0, c], tip: p.accent });
      }), [hit(0, [0, -0.1, 0], [0, -0.45, 0], 0.22)]);
    case 'stag_head':
      return one([
        tube([[0, 0.04, -0.3], [0, 0.04, 0.02], [0, -0.15, 0.3], [0, -0.3, 0.55]], [0.22, 0.3, 0.17, 0.11], p.hide, { sides: 7 }),
        tube([[0, 0.34, -0.2], [0, 0.26, 0.12], [0, -0.14, 0.45]], [0.09, 0.15, 0.03], p.light, { flat: 0.4 }),
        tube([[0, 0.3, 0.03], [0, 0.22, 0.26], [0, 0.04, 0.37]], [0, 0.07, 0], p.core, { sides: 4, flat: 0.45, glow: 1 }),
        ball([0, -0.29, 0.57], [0.1, 0.08, 0.07], p.dark),
        tube([[0, -0.2, -0.05], [0, -0.36, 0.2], [0, -0.66, 0.2]], [0.12, 0.13, 0], p.accent, { sides: 5, tip: p.eye }),
        ...[-1, 1].map((s) => tube([[s * 0.24, 0.1, -0.14], [s * 0.52, 0.12, -0.22], [s * 0.72, 0, -0.28]], [0.07, 0.11, 0], p.hide,
          { flat: 0.35 })),
        ...eyes(p, 0.19, 0.06, 0.25, 0.066),
      ], [hit(0, [0, 0.03, -0.1], [0, -0.2, 0.42], 0.24)], { horn: [0.16, 0.26, -0.08] });
    case 'antler': {
      const beam: V3[] = [[0, 0, 0], [0.34, 0.36, -0.08], [0.82, 0.62, -0.2], [1.06, 1.08, -0.18], [0.96, 1.52, 0.02]];
      return one([
        tube(beam, [0.12, 0.11, 0.09, 0.065, 0], p.bone, { tip: p.accent }),
        ...([[1, [0.34, 0.86, 0.28]], [2, [1.36, 0.66, 0.1]], [2, [0.66, 1.14, 0.06]], [3, [1.48, 1.32, -0.2]]] as const)
          .map(([from, to]) => tube([beam[from], [(beam[from][0] + to[0]) / 2 + 0.05, (beam[from][1] + to[1]) / 2 - 0.04, (beam[from][2] + to[2]) / 2], [...to]],
            [0.07, 0.05, 0], p.bone, { sides: 5, tip: p.accent })),
      ], [hit(0, beam[0], beam[1], 0.14), hit(0, beam[1], beam[2], 0.14), hit(0, beam[2], beam[3], 0.14), hit(0, beam[3], beam[4], 0.12)]);
    }
    case 'mane':
      return one(Array.from({ length: 11 }, (_, i) => {
        const t = (i / 10) * 2 - 1;
        const y = -0.2 - t * t * 0.55;
        return tube([[t * 0.55, y, 0.28], [t * 0.95, y + 0.26, -0.05], [t * 1.08, y + 0.18, -0.55]], [0.11, 0.2, 0], i % 2 ? p.accent : p.dark,
          { flat: 0.25, face: [t, 1, 0], tip: p.eye });
      }), [hit(0, [-0.5, -0.2, 0], [0.5, -0.2, 0], 0.22)]);
    case 'drake_head':
      return one([
        tube([[0, 0.02, -0.34], [0, 0.04, 0.02], [0, -0.05, 0.34], [0, -0.1, 0.72]], [0.22, 0.32, 0.19, 0.09], p.hide, { sides: 7 }),
        tube([[0, 0.31, -0.24], [0, 0.26, 0.12], [0, 0.05, 0.5]], [0.08, 0.18, 0.03], p.dark, { flat: 0.45 }),
        spike(p, [0, -0.02, 0.6], [0, 0.22, 0.52], 0.07),
        tube([[0, -0.24, -0.1], [0, -0.36, 0.22], [0, -0.3, 0.62]], [0.17, 0.11, 0.04], p.light, { flat: 0.55 }),
        ball([0, -0.19, 0.22], [0.11, 0.07, 0.24], p.core, { glow: 0.9 }),
        ...[-1, 1].flatMap((s) => [0.28, 0.45, 0.6].map((z) => spike(p, [s * 0.11, -0.12, z], [s * 0.13, -0.29, z + 0.02], 0.038))),
        ...eyes(p, 0.19, 0.08, 0.27, 0.07),
      ], [hit(0, [0, 0.02, -0.1], [0, -0.1, 0.55], 0.24)], { horn: [0.17, 0.24, -0.14] });
    case 'drake_horn':
      return one([
        tube([[0, 0, 0], [0.2, 0.24, -0.26], [0.28, 0.34, -0.66], [0.22, 0.54, -0.9]], [0.11, 0.085, 0.05, 0], p.bone, { tip: p.accent }),
        spike(p, [0.1, 0.02, -0.1], [0.44, 0.08, -0.34], 0.07),
      ], [hit(0, [0.02, 0.02, -0.02], [0.27, 0.34, -0.62], 0.11)]);
    default:
      throw new Error(`unknown part ${kind}`);
  }
}
