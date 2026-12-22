import { expect, test } from 'vitest';
import type { PlayerState } from '../config/contracts';
import { addModifier, placeModifier, remaining, removeModifier, swapSlots, type Slots } from './forge';

const owned: PlayerState['modifiers'] = {
  SPLIT_3: 2, BOUNCE_2: 1, GIGANTIFY: 1,
  PIERCE_ARMOR: 0, DELAY_NOVA: 0, HOMING_ARC: 0, GRAVITY_VORTEX: 0, CHAIN_CATALYST: 0,
};
const empty: Slots = [null, null, null];

test('only owned modifiers can be placed', () => {
  expect(addModifier(empty, 'HOMING_ARC', owned)).toBe(empty);
  expect(placeModifier(empty, 1, 'BOUNCE_2', owned)).toEqual([null, 'BOUNCE_2', null]);
});

test('duplicates stop at the owned count', () => {
  const two = addModifier(addModifier(empty, 'SPLIT_3', owned), 'SPLIT_3', owned);
  expect(two).toEqual(['SPLIT_3', 'SPLIT_3', null]);
  expect(remaining(two, owned, 'SPLIT_3')).toBe(0);
  expect(addModifier(two, 'SPLIT_3', owned)).toBe(two);
  expect(placeModifier(two, 2, 'SPLIT_3', owned)).toBe(two);
});

test('placing over a slot replaces it, and a full circle takes nothing more', () => {
  const full: Slots = ['SPLIT_3', 'BOUNCE_2', 'SPLIT_3'];
  expect(addModifier(full, 'GIGANTIFY', owned)).toBe(full);
  expect(placeModifier(full, 1, 'GIGANTIFY', owned)).toEqual(['SPLIT_3', 'GIGANTIFY', 'SPLIT_3']);
  expect(placeModifier(full, 1, 'BOUNCE_2', owned)).toBe(full);
});

test('swapping exchanges or moves, removing empties', () => {
  expect(swapSlots(['SPLIT_3', 'BOUNCE_2', null], 0, 1)).toEqual(['BOUNCE_2', 'SPLIT_3', null]);
  expect(swapSlots(['SPLIT_3', null, null], 0, 2)).toEqual([null, null, 'SPLIT_3']);
  expect(removeModifier(['SPLIT_3', null, null], 0)).toEqual(empty);
  expect(removeModifier(empty, 0)).toBe(empty);
});
