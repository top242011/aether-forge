// The grammar of docs/SPELL_GRAMMAR.md as data. Pure: no Three.js, no game state.
import {
  MODIFIERS, type DeliveryId, type ModifierId, type ReactionId, type SpellInfo, type SpellSpec, type VfxKind,
} from '../config/contracts';
import { ELEMENTS, type ElementId } from '../config/elements';

export interface Delivery {
  kind: 'projectile' | 'ray' | 'area' | 'barrier';
  noun: string;
  damage: number;
  mana: number;
  breakFactor: number;
  /** Projectile speed in units per second. */
  speed: number;
  /** Projectile or beam thickness; blast radius for areas; bash reach for the barrier. */
  radius: number;
  /** Flight distance, beam length or placement range. */
  range: number;
  /** Projectiles only: explodes with this radius. */
  splash: number;
  /** Projectiles per cast before SPLIT_3. */
  count: number;
  /** Crater radius and depth; 0 for none. */
  crater: [number, number];
  vfx: VfxKind;
}

const d = (
  kind: Delivery['kind'], noun: string, damage: number, mana: number, breakFactor: number, speed: number,
  radius: number, range: number, crater: [number, number], vfx: VfxKind, splash = 0, count = 1,
): Delivery => ({ kind, noun, damage, mana, breakFactor, speed, radius, range, crater, vfx, splash, count });

export const DELIVERY: Record<DeliveryId, Delivery> = {
  ARROW: d('projectile', 'Arrow', 22, 8, 1, 45, 0.15, 60, [0.8, 0.3], 'arrow'),
  ORB: d('projectile', 'Orb', 30, 16, 1, 18, 0.5, 45, [2, 0.8], 'orb', 3.5),
  LANCE: d('projectile', 'Lance', 38, 18, 2.5, 32, 0.3, 50, [1.5, 0.8], 'lance'),
  RAIN: d('projectile', 'Rain', 9, 22, 0.6, 24, 0.45, 30, [0.9, 0.35], 'rain_drop', 1.2, 5),
  BEAM: d('ray', 'Ray', 28, 18, 1.2, 0, 0.25, 40, [1.2, 0.45], 'beam'),
  SHATTER: d('area', 'Quake', 34, 24, 2, 0, 5, 18, [5, 2.2], 'circle'),
  NOVA: d('area', 'Nova', 24, 20, 1, 0, 5.5, 0, [2, 0.35], 'circle'),
  MINE: d('area', 'Snare', 36, 14, 1.5, 0, 3.5, 20, [2.5, 1.2], 'mine'),
  BARRIER: d('barrier', 'Aegis', 12, 10, 1, 0, 2.5, 0, [0, 0], 'barrier'),
};

/** Mana surcharge per copy, as a fraction of the delivery cost. */
const SURCHARGE: Record<ModifierId, number> = {
  SPLIT_3: 0.5, BOUNCE_2: 0.3, PIERCE_ARMOR: 0.25, DELAY_NOVA: 0.35,
  HOMING_ARC: 0.25, GRAVITY_VORTEX: 0.35, CHAIN_CATALYST: 0.35, GIGANTIFY: 0.4,
};

export const MAX_SPLIT = 27;

export const BEATS: Record<ElementId, readonly [ElementId, ElementId]> = {
  earth: ['fire', 'lightning'],
  water: ['earth', 'fire'],
  wind: ['ice', 'lightning'],
  fire: ['wind', 'ice'],
  ice: ['water', 'gravity'],
  lightning: ['water', 'gravity'],
  gravity: ['earth', 'wind'],
};

export function matchup(attack: ElementId, defend: ElementId): number {
  if (attack === defend || BEATS[defend].includes(attack)) return 0.6;
  return BEATS[attack].includes(defend) ? 1.5 : 1;
}

export const WEAK_POINT = 2;
export const SHATTER_MULTIPLIER = 2.2;
export const THERMAL_MULTIPLIER = 1.8;

export const REACTION_PAIRS: Record<ReactionId, readonly [ElementId, ElementId]> = {
  FIRE_TORNADO: ['fire', 'wind'],
  DEEP_FREEZE: ['water', 'ice'],
  ELECTRO_CHAIN: ['water', 'lightning'],
  THERMAL_SHOCK: ['fire', 'ice'],
  CRYSTAL_RESONANCE: ['earth', 'lightning'],
  METEOR_SINGULARITY: ['gravity', 'earth'],
  MIST_VEIL: ['water', 'wind'],
};

export function reactionFor(a: ElementId, b: ElementId): ReactionId | null {
  for (const [id, [x, y]] of Object.entries(REACTION_PAIRS)) {
    if ((a === x && b === y) || (a === y && b === x)) return id as ReactionId;
  }
  return null;
}

export interface Stats {
  spec: SpellSpec;
  delivery: Delivery;
  /** Copies of each modifier. */
  n: Record<ModifierId, number>;
  /** Projectiles, beams, areas or orbiting shields per cast. */
  count: number;
  /** Damage of one hit before charge, matchup, weak point and reaction. */
  damage: number;
  /** GIGANTIFY size factor. */
  size: number;
  speed: number;
  breakFactor: number;
  manaCost: number;
  /** Damage a barrier can absorb. */
  durability: number;
}

export function build(spec: SpellSpec): Stats {
  const delivery = DELIVERY[spec.delivery];
  const n = {} as Record<ModifierId, number>;
  for (const id of MODIFIERS) n[id] = 0;
  for (const id of spec.modifiers) if (id) n[id]++;

  const split = 3 ** n.SPLIT_3;
  const count = Math.min(MAX_SPLIT, delivery.count * split);
  // Where the cap bites (RAIN), the survivors carry the damage of the drops that were cut.
  const capped = (delivery.count * split) / count;
  const size = 1.6 ** n.GIGANTIFY;
  let surcharge = 1;
  for (const id of MODIFIERS) surcharge += SURCHARGE[id] * n[id];
  return {
    spec, delivery, n, count, size,
    damage: delivery.damage * 0.45 ** n.SPLIT_3 * capped * 1.3 ** n.GIGANTIFY,
    speed: delivery.speed * 0.75 ** n.GIGANTIFY,
    breakFactor: delivery.breakFactor * (1 + 0.25 * Math.max(0, n.PIERCE_ARMOR - 1)),
    manaCost: Math.round(delivery.mana * surcharge),
    durability: 40 * size * 1.35 ** n.SPLIT_3,
  };
}

const ELEMENT_WORD: Record<ElementId, string> = {
  earth: 'Stone', water: 'Tide', wind: 'Gale', fire: 'Ember', ice: 'Frost', lightning: 'Storm', gravity: 'Void',
};

/** One, two and three copies, then the ending used when all three slots differ. */
const WORDS: Record<ModifierId, [string, string, string, string]> = {
  SPLIT_3: ['Trine', 'Ninefold', 'Myriad', 'of the Triad'],
  BOUNCE_2: ['Echoing', 'Resounding', 'Endless', 'of Echoes'],
  PIERCE_ARMOR: ['Piercing', 'Rending', 'Sundering', 'of Thorns'],
  DELAY_NOVA: ['Lingering', 'Haunting', 'Undying', 'of Afterglow'],
  HOMING_ARC: ['Seeking', 'Hunting', 'Unerring', 'of the Hunt'],
  GRAVITY_VORTEX: ['Swirling', 'Abyssal', 'Devouring', 'of the Maelstrom'],
  CHAIN_CATALYST: ['Linked', 'Branching', 'Cascading', 'of Chains'],
  GIGANTIFY: ['Great', 'Colossal', 'Titanic', 'of Titans'],
};

function name(stats: Stats): string {
  const used = MODIFIERS.filter((id) => stats.n[id] > 0);
  const last = used.length === 3 ? used.pop()! : null;
  return [
    ...used.map((id) => WORDS[id][stats.n[id] - 1]),
    ELEMENT_WORD[stats.spec.element],
    stats.delivery.noun,
    ...(last ? [WORDS[last][3]] : []),
  ].join(' ');
}

const title = (id: string) => id.toLowerCase().replace(/(^|_)(\w)/g, (_, gap, c) => (gap ? ' ' : '') + c.toUpperCase());

/** `damage` is the whole first volley at full charge, before matchup. */
export function describeSpell(spec: SpellSpec, damageMultiplier = 1): SpellInfo {
  const stats = build(spec);
  const hints: string[] = [];
  for (const element of Object.keys(ELEMENTS) as ElementId[]) {
    const reaction = reactionFor(spec.element, element);
    if (reaction) hints.push(`+ ${element}: ${title(reaction)}`);
  }
  if (spec.element === 'earth' || spec.delivery === 'LANCE') hints.push(`frozen: Shatter ${SHATTER_MULTIPLIER}x`);
  const volley = stats.delivery.kind === 'barrier' ? 1 : stats.count;
  return {
    name: name(stats),
    damage: Math.round(stats.damage * volley * damageMultiplier),
    manaCost: stats.manaCost,
    reactionHints: hints,
  };
}
