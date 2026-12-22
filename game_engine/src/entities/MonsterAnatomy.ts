/** Seeded blueprints: what a monster is made of. MonsterFactory turns them into meshes. */
import type { BiomeId } from '../config/contracts';
import type { ElementId } from '../config/elements';

export type Motion = 'breathe' | 'swing' | 'float_orbit' | 'flap' | 'wag';

export interface SubPartSpec {
  id: string;
  kind: string;
  socket: string;
  mirrorX: boolean;
  scale: number;
  isWeakPoint: boolean; // 2.0x damage, applied by spells
  breakHp: number | null; // null = cannot be broken off
  motion: Motion | null;
}
export interface BodyPartNode extends SubPartSpec { children: SubPartSpec[] }
export interface MonsterBlueprint {
  seed: number;
  level: number;
  isBoss: boolean;
  element: ElementId;
  torso: string;
  parts: BodyPartNode[];
}

export const ARCHETYPES = [
  'horned_beast', 'winged_stalker', 'stone_golem', 'floating_sentinel', 'crystal_wolf', 'ice_wraith',
] as const;
export const BOSSES = ['antlered_guardian', 'golem_colossus', 'frost_drake'] as const;
export type SpeciesId = (typeof ARCHETYPES)[number] | (typeof BOSSES)[number];
export const SPECIES_IDS: readonly SpeciesId[] = [...ARCHETYPES, ...BOSSES];

export interface Attack {
  kind: 'melee' | 'ranged';
  /** Melee: how far ahead the circle is centred. Ranged: firing distance. */
  range: number;
  radius: number;
  damage: number;
  /** Instance id of the part that performs it; breaking that part removes the attack. */
  part?: string;
  /** Only used when no other attack is left. */
  fallback?: boolean;
}

export interface Species {
  name: string;
  biome: BiomeId;
  elements: readonly ElementId[];
  boss: boolean;
  hp: number;
  speed: number;
  mass: number;
  /** Fraction of damage the hide stops, unless the hit ignores armour. */
  armor: number;
  maxBreak: number;
  /** Hover height; broken wings bring it to the ground. */
  fly: number;
  attacks: readonly Attack[];
}

const MEADOW = ['wind', 'water', 'fire'] as const;
const RUINS = ['earth', 'lightning', 'gravity'] as const;
const FROST = ['ice', 'water', 'gravity'] as const;
const melee = (range: number, radius: number, damage: number, part?: string): Attack =>
  ({ kind: 'melee', range, radius, damage, part });
const ranged = (range: number, radius: number, damage: number, part?: string): Attack =>
  ({ kind: 'ranged', range, radius, damage, part });

export const SPECIES: Record<SpeciesId, Species> = {
  horned_beast: {
    name: 'Horned Beast', biome: 'sunlit_meadow', elements: MEADOW, boss: false,
    hp: 90, speed: 4.2, mass: 1.4, armor: 0.15, maxBreak: 60, fly: 0, attacks: [melee(1.9, 1.7, 14)],
  },
  winged_stalker: {
    name: 'Winged Stalker', biome: 'sunlit_meadow', elements: MEADOW, boss: false,
    hp: 60, speed: 4.6, mass: 0.8, armor: 0, maxBreak: 40, fly: 1.3, attacks: [ranged(11, 1.6, 10)],
  },
  stone_golem: {
    name: 'Stone Golem', biome: 'ancient_ruins', elements: RUINS, boss: false,
    hp: 140, speed: 2.6, mass: 2.2, armor: 0.35, maxBreak: 90, fly: 0,
    attacks: [melee(1.9, 2.1, 18, 'arm_R'), melee(1.9, 2.1, 18, 'arm_L'), { ...melee(1.1, 1.3, 8, 'head'), fallback: true }],
  },
  floating_sentinel: {
    name: 'Floating Sentinel', biome: 'ancient_ruins', elements: RUINS, boss: false,
    hp: 75, speed: 3, mass: 1, armor: 0.2, maxBreak: 50, fly: 1.2, attacks: [ranged(13, 1.5, 12)],
  },
  crystal_wolf: {
    name: 'Crystal Wolf', biome: 'frost_plains', elements: FROST, boss: false,
    hp: 70, speed: 5.4, mass: 1, armor: 0.1, maxBreak: 45, fly: 0, attacks: [melee(1.7, 1.5, 12)],
  },
  ice_wraith: {
    name: 'Ice Wraith', biome: 'frost_plains', elements: FROST, boss: false,
    hp: 65, speed: 3.4, mass: 0.8, armor: 0, maxBreak: 40, fly: 0.5,
    attacks: [ranged(12, 1.6, 11, 'arm_R'), ranged(12, 1.6, 11, 'arm_L')],
  },
  antlered_guardian: {
    name: 'Antlered Guardian', biome: 'sunlit_meadow', elements: MEADOW, boss: true,
    hp: 900, speed: 3.8, mass: 5, armor: 0.25, maxBreak: 260, fly: 0,
    attacks: [melee(3.2, 3.2, 26), ranged(15, 2.8, 20, 'halo')],
  },
  golem_colossus: {
    name: 'Ruin Colossus', biome: 'ancient_ruins', elements: RUINS, boss: true,
    hp: 1200, speed: 2.4, mass: 7, armor: 0.4, maxBreak: 320, fly: 0,
    attacks: [melee(4, 4.2, 34, 'giant_arm'), melee(3, 2.8, 22, 'arm_L'), { ...melee(2, 2.4, 14, 'head'), fallback: true }],
  },
  frost_drake: {
    name: 'Frost Drake', biome: 'frost_plains', elements: ['ice'], boss: true,
    hp: 1000, speed: 4, mass: 5, armor: 0.25, maxBreak: 280, fly: 1.4,
    attacks: [melee(3.6, 2.8, 24), ranged(16, 3, 22, 'head')],
  },
};

/** mulberry32 */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Extra = Partial<BodyPartNode>;
const part = (id: string, kind: string, socket: string, extra: Extra = {}): BodyPartNode =>
  ({ id, kind, socket, mirrorX: false, scale: 1, isWeakPoint: false, breakHp: null, motion: null, children: [], ...extra });
const pair = (id: string, kind: string, socket: string, extra: Extra = {}) =>
  part(id, kind, socket, { mirrorX: true, ...extra });
const core = (socket = 'chest', scale = 1) => part('core_glow', 'core', socket, { isWeakPoint: true, scale, motion: 'breathe' });

export function createBlueprint(species: SpeciesId, seed: number, level = 1): MonsterBlueprint {
  const info = SPECIES[species];
  const rand = random(seed);
  const vary = (spread = 0.1) => 1 + (rand() * 2 - 1) * spread;
  const element = info.elements[Math.floor(rand() * info.elements.length)];
  const tough = 1 + 0.2 * (level - 1);
  const hp = (base: number) => Math.round(base * tough);
  // Controlled asymmetry: at most one lopsided feature per monster.
  const lopsided = rand() < 0.4;
  const side = rand() < 0.5 ? 1 : 0;
  const growth = (socket: string, kind: string) =>
    lopsided ? [part('growth', kind, `${socket}_${side ? 'R' : 'L'}`, { scale: vary(0.2), breakHp: hp(20) })] : [];

  const parts: BodyPartNode[] = [];
  switch (species) {
    case 'horned_beast':
      parts.push(
        part('head', 'beast_head', 'head', {
          scale: vary(), motion: 'breathe',
          children: [pair('horn', 'bull_horn', 'horn', { scale: vary(0.2), breakHp: hp(30) })],
        }),
        pair('leg_f', 'leg_thick', 'leg_front', { breakHp: hp(34), scale: vary(0.06) }),
        pair('leg_b', 'leg_hock', 'leg_back', { breakHp: hp(34), scale: vary(0.06) }),
        part('plates', 'back_plates', 'back', { scale: vary(), breakHp: hp(30) }),
        part('tail', 'tail_tuft', 'tail', { motion: 'wag', breakHp: hp(22), scale: vary() }),
        core(),
        ...growth('side', 'spikes'),
      );
      break;
    case 'winged_stalker':
      parts.push(
        part('head', 'bird_head', 'head', {
          scale: vary(), motion: 'breathe',
          children: [part('crest', 'crest', 'crest', { scale: vary(0.25) })],
        }),
        pair('wing', 'wing', 'wing', { motion: 'flap', breakHp: hp(24), scale: vary(0.12) }),
        pair('talon', 'talon', 'leg', { motion: 'swing', breakHp: hp(14) }),
        part('tail', 'tail_stinger', 'tail', { motion: 'wag', breakHp: hp(20), scale: vary(0.15) }),
        core(),
        ...growth('side', 'spikes'),
      );
      break;
    case 'stone_golem':
    case 'golem_colossus': {
      const boss = species === 'golem_colossus';
      const arm = { motion: 'swing' as const, breakHp: hp(boss ? 190 : 45), children: [part('knuckle', 'knuckle', 'fist', { scale: vary(0.2) })] };
      parts.push(
        part('head', 'golem_head', 'head', { scale: vary(0.08), motion: 'breathe' }),
        ...(boss
          ? [part('giant_arm', 'golem_arm', 'arm_R', { ...arm, scale: 1.3, breakHp: hp(260) }),
            part('arm_L', 'golem_arm', 'arm_L', { ...arm, scale: 0.9 })]
          : [pair('arm', 'golem_arm', 'arm', { ...arm, scale: vary(0.08) })]),
        pair('leg', 'golem_leg', 'leg', { breakHp: hp(boss ? 150 : 45) }),
        pair('pauldron', 'boulder', 'pauldron', { scale: vary(0.2), breakHp: hp(boss ? 100 : 26) }),
        part('back', 'shard_cluster', 'back', { scale: vary(0.25), breakHp: hp(boss ? 100 : 26) }),
        core(),
        ...(boss ? [] : growth('side', 'spikes')),
      );
      break;
    }
    case 'floating_sentinel':
      parts.push(
        part('eye', 'sentinel_eye', 'chest', { isWeakPoint: true, motion: 'breathe' }),
        part('halo', 'halo', 'halo', { motion: 'float_orbit', breakHp: hp(24), scale: vary() }),
        pair('blade', 'orbit_blade', 'orbit', { motion: 'float_orbit', breakHp: hp(18), scale: vary(0.15) }),
        pair('shard', 'orbit_shard', 'orbit_low', { motion: 'float_orbit', breakHp: hp(12), scale: vary(0.2) }),
        part('spike', 'under_spike', 'tail', { motion: 'breathe', breakHp: hp(20), scale: vary(0.2) }),
        ...growth('side', 'orbit_shard'),
      );
      break;
    case 'crystal_wolf':
      parts.push(
        part('head', 'wolf_head', 'head', {
          scale: vary(0.06), motion: 'breathe',
          children: [pair('ear', 'ear', 'ear', { scale: vary(0.2), breakHp: hp(10) })],
        }),
        pair('leg_f', 'leg_lean', 'leg_front', { breakHp: hp(26) }),
        pair('leg_b', 'leg_hock', 'leg_back', { breakHp: hp(26), scale: 0.88 }),
        part('mane', 'crystal_mane', 'back', { scale: vary(0.2), breakHp: hp(28) }),
        part('tail', 'tail_brush', 'tail', { motion: 'wag', breakHp: hp(20), scale: vary(0.12) }),
        core(),
        ...growth('side', 'shard_cluster'),
      );
      break;
    case 'ice_wraith':
      parts.push(
        part('head', 'hood', 'head', {
          scale: vary(0.08), motion: 'breathe',
          children: [part('crown', 'crown', 'crown', { scale: vary(0.2), breakHp: hp(16) })],
        }),
        pair('arm', 'wraith_arm', 'arm', { motion: 'swing', breakHp: hp(20), scale: vary(0.1) }),
        pair('shoulder', 'ice_shoulder', 'pauldron', { breakHp: hp(14), scale: vary(0.25) }),
        part('tatters', 'tatters', 'tail', { motion: 'wag' }),
        core(),
        ...growth('side', 'shard_cluster'),
      );
      break;
    case 'antlered_guardian':
      parts.push(
        part('head', 'stag_head', 'head', {
          motion: 'breathe',
          children: [pair('antler', 'antler', 'horn', { scale: vary(0.12), breakHp: hp(110) })],
        }),
        pair('leg_f', 'leg_long', 'leg_front', { breakHp: hp(150) }),
        pair('leg_b', 'leg_hock', 'leg_back', { breakHp: hp(150), scale: 2.05 }),
        part('mane', 'mane', 'back', { scale: vary() }),
        part('halo', 'halo', 'halo', { motion: 'breathe', breakHp: hp(120), scale: 1.9 }),
        part('tail', 'tail_tuft', 'tail', { motion: 'wag', scale: 2 }),
        core('chest', 1.9),
        ...growth('side', 'spikes'),
      );
      break;
    case 'frost_drake':
      parts.push(
        part('head', 'drake_head', 'head', {
          motion: 'breathe',
          children: [pair('horn', 'drake_horn', 'horn', { scale: vary(0.2), breakHp: hp(90) })],
        }),
        pair('wing', 'wing', 'wing', { motion: 'flap', breakHp: hp(140), scale: 2.5 }),
        pair('leg_f', 'leg_thick', 'leg_front', { breakHp: hp(130), scale: 1.5 }),
        pair('leg_b', 'leg_hock', 'leg_back', { breakHp: hp(130), scale: 1.7 }),
        part('spines', 'crystal_mane', 'back', { scale: 2, breakHp: hp(100) }),
        part('tail', 'tail_stinger', 'tail', { motion: 'wag', scale: 2.6, breakHp: hp(130) }),
        core('chest', 2),
        ...growth('side', 'shard_cluster'),
      );
      break;
  }
  return { seed, level, isBoss: info.boss, element, torso: species, parts };
}
