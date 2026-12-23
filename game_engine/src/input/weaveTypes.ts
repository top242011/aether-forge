// The two-handed casting of docs/MAGIC.md, shared by the reader (weave.ts), the HUD (ui/WeaveBar.tsx) and main.ts.
import type { ModifierId } from '../config/contracts';
import type { ElementId } from '../config/elements';

export const ROOTS = ['stone', 'needle', 'fork', 'wave', 'leaf', 'thread', 'horns', 'link'] as const;
export type Root = (typeof ROOTS)[number];

/** What the left hand means by a root. */
export const ROOT_ELEMENT: Record<Root, ElementId | null> = {
  stone: 'earth', needle: 'fire', fork: 'lightning', wave: 'water', leaf: 'wind', thread: 'ice', horns: 'gravity',
  link: null,
};
/** What the right hand means by a root. */
export const ROOT_KNOT: Record<Root, ModifierId> = {
  stone: 'DELAY_NOVA', needle: 'PIERCE_ARMOR', fork: 'BOUNCE_2', wave: 'SPLIT_3', leaf: 'GIGANTIFY',
  thread: 'HOMING_ARC', horns: 'GRAVITY_VORTEX', link: 'CHAIN_CATALYST',
};

/** The spell being woven. A new object whenever something changes, and only then. */
export interface WeaveState {
  /** The roots the hands are forming in the loom now, before they count. */
  forming: { left: Root | null; right: Root | null };
  /** Chosen by the left hand and not yet cast; null when the element was not chosen by hand. */
  element: ElementId | null;
  /** At most three. */
  knots: readonly ModifierId[];
  /** The last knot was refused because the player does not own enough of it. Cleared when the right hand changes. */
  refused: ModifierId | null;
}
export const NO_WEAVE: WeaveState = { forming: { left: null, right: null }, element: null, knots: [], refused: null };
