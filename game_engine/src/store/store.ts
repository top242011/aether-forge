// The only bridge from the game to React: discrete values, copied about 10 times a second.
import { createStore } from 'zustand/vanilla';
import type { GameContext } from '../config/contracts';

export function snapshot(ctx: GameContext, camActive: boolean) {
  const { player, boss, input, forge } = ctx;
  return {
    // Rounded so that regeneration does not count as a change on every sample.
    hp: Math.ceil(player.hp),
    maxHp: Math.round(player.maxHp),
    mana: Math.floor(player.mana),
    maxMana: Math.round(player.maxMana),
    level: player.level,
    xp: Math.floor(player.xp),
    xpToNext: Math.round(player.xpToNext),
    boss: boss && {
      name: boss.name, element: boss.element,
      hp: Math.ceil(boss.hp), maxHp: Math.round(boss.maxHp),
      break: Math.floor(boss.break), maxBreak: Math.round(boss.maxBreak),
    },
    element: input.element,
    forgeOpen: input.forgeOpen,
    delivery: forge.delivery,
    slots: [...forge.modifiers] as typeof forge.modifiers,
    owned: { ...player.modifiers },
    biome: ctx.world.biomeAt(player.position.x, player.position.z),
    cam: camActive,
  };
}

export type HudState = ReturnType<typeof snapshot>;

/** Fill fraction of a bar, safe for empty, overfull and undefined maxima. */
export const ratio = (value: number, max: number): number =>
  max > 0 ? Math.min(1, Math.max(0, value / max)) || 0 : 0;

export function createHudStore(ctx: GameContext, camActive: () => boolean) {
  const store = createStore<HudState>(() => snapshot(ctx, camActive()));
  return Object.assign(store, {
    /** Sets state only for the values that changed. */
    sync() {
      const next = snapshot(ctx, camActive());
      const previous = store.getState();
      const changed = (Object.keys(next) as (keyof HudState)[])
        .filter((key) => JSON.stringify(next[key]) !== JSON.stringify(previous[key]));
      if (changed.length) store.setState(Object.fromEntries(changed.map((key) => [key, next[key]])));
    },
  });
}

export type HudStore = ReturnType<typeof createHudStore>;
