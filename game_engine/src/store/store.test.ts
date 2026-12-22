import { expect, test, vi } from 'vitest';
import type { GameContext } from '../config/contracts';
import { createHudStore, ratio } from './store';

const context = () => ({
  player: {
    position: { x: 0, y: 0, z: 0 }, hp: 100, maxHp: 100, mana: 50, maxMana: 100, level: 1, xp: 0, xpToNext: 100,
    modifiers: { SPLIT_3: 1 },
  },
  boss: null,
  input: { element: 'fire', forgeOpen: false },
  forge: { delivery: 'ARROW', modifiers: [null, null, null] },
  world: { biomeAt: () => 'sunlit_meadow' },
}) as unknown as GameContext;

test('state is set only when a shown value changes', () => {
  const ctx = context();
  const store = createHudStore(ctx, () => false);
  const listener = vi.fn();
  store.subscribe(listener);

  store.sync();
  ctx.player.mana = 50.4; // same whole number
  ctx.player.position.x = 3;
  store.sync();
  expect(listener).not.toHaveBeenCalled();

  ctx.player.mana = 51;
  store.sync();
  expect(listener).toHaveBeenCalledOnce();
  expect(store.getState().mana).toBe(51);
});

test('in-place changes to the forge and the boss are seen', () => {
  const ctx = context();
  const store = createHudStore(ctx, () => false);
  ctx.forge.modifiers[0] = 'SPLIT_3';
  ctx.boss = { name: 'Golem', element: 'earth', hp: 10, maxHp: 10, break: 0, maxBreak: 5 };
  store.sync();
  expect(store.getState().slots[0]).toBe('SPLIT_3');
  expect(store.getState().boss?.name).toBe('Golem');

  ctx.boss.hp = 4;
  store.sync();
  expect(store.getState().boss?.hp).toBe(4);
  ctx.boss = null;
  store.sync();
  expect(store.getState().boss).toBeNull();
});

test('bar fill stays between 0 and 1', () => {
  expect(ratio(0, 100)).toBe(0);
  expect(ratio(-5, 100)).toBe(0);
  expect(ratio(150, 100)).toBe(1);
  expect(ratio(1, 0)).toBe(0);
  expect(ratio(NaN, 100)).toBe(0);
});
