// Forge Circle rules: three modifier slots, limited by how many of each the player owns.
import type { ModifierId, PlayerState, SpellSpec } from '../config/contracts';

export type Slots = SpellSpec['modifiers'];
type Owned = PlayerState['modifiers'];

export const remaining = (slots: Slots, owned: Owned, id: ModifierId): number =>
  owned[id] - slots.filter((slot) => slot === id).length;

/** Puts `id` in slot `index`, replacing what was there. Unchanged if no copy is left. */
export function placeModifier(slots: Slots, index: number, id: ModifierId, owned: Owned): Slots {
  if (slots[index] === id || remaining(slots, owned, id) <= 0) return slots;
  return slots.map((slot, i) => (i === index ? id : slot)) as Slots;
}

/** Places into the first empty slot. */
export function addModifier(slots: Slots, id: ModifierId, owned: Owned): Slots {
  const index = slots.indexOf(null);
  return index < 0 ? slots : placeModifier(slots, index, id, owned);
}

export function removeModifier(slots: Slots, index: number): Slots {
  if (!slots[index]) return slots;
  return slots.map((slot, i) => (i === index ? null : slot)) as Slots;
}

/** Exchanges two slots; with one of them empty this moves the modifier. */
export function swapSlots(slots: Slots, a: number, b: number): Slots {
  if (slots[a] === slots[b]) return slots;
  const next = [...slots] as Slots;
  [next[a], next[b]] = [slots[b], slots[a]];
  return next;
}
