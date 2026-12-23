import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { StoreApi } from 'zustand';
import type { GameContext, GameEvents, GameSystem, SpellInfo, SpellSpec } from '../config/contracts';
import type { Camera } from '../input/camera';
import type { WeaveState } from '../input/weaveTypes';
import { createHudStore } from '../store/store';
import { CameraBox } from './CameraBox';
import { createDamageNumbers, DamageNumbers } from './DamageNumbers';
import { HudOverlay } from './HudOverlay';
import { drawMinimap } from './minimap';
import { SpellForgeModal, type ForgeActions } from './SpellForgeModal';
import './ui.css';

const SAMPLE_SECONDS = 0.1;

/** True while the Forge is open; main.ts slows game time with it. */
export const paused = { value: false };

export interface UiHooks {
  describe(spec: SpellSpec): SpellInfo;
  testFire(): void;
  camActive(): boolean;
  webcam: Camera;
  woven: StoreApi<WeaveState>;
}

export function createUi(ctx: GameContext, hooks: UiHooks): GameSystem {
  const store = createHudStore(ctx, hooks.camActive);
  const numbers = createDamageNumbers(ctx.camera);
  const minimap = createRef<HTMLCanvasElement>();
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  const onDamage = (hit: GameEvents['damage:dealt']) => numbers.spawn(hit);
  ctx.events.addEventListener('damage:dealt', onDamage);

  let elapsed = 0;
  let open = false;
  let relock = false;

  // Called whenever the Forge may have opened or closed.
  const pointer = () => {
    if (ctx.input.forgeOpen === open) return;
    open = paused.value = ctx.input.forgeOpen;
    if (open) {
      relock = document.pointerLockElement !== null;
      if (relock) document.exitPointerLock();
    } else if (relock && canvas) {
      // Browsers may refuse this after Esc; the next click on the game captures the mouse instead.
      void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
    }
  };

  const actions: ForgeActions = {
    describe: hooks.describe,
    // The Forge covers the view, so it closes to show the spell.
    testFire() {
      actions.close();
      hooks.testFire();
    },
    setElement(element) {
      ctx.input.element = element;
      store.sync();
    },
    setDelivery(delivery) {
      ctx.forge.delivery = delivery;
      store.sync();
    },
    setSlots(slots) {
      ctx.forge.modifiers = slots;
      store.sync();
    },
    close() {
      ctx.input.forgeOpen = false;
      pointer(); // still inside the user's gesture
      store.sync();
    },
  };

  const host = document.createElement('div');
  document.querySelector('#ui')!.append(host);
  const root = createRoot(host);
  root.render(
    <>
      <DamageNumbers numbers={numbers} />
      <HudOverlay store={store} minimap={minimap} />
      <CameraBox camera={hooks.webcam} weave={hooks.woven} />
      <SpellForgeModal store={store} actions={actions} />
    </>,
  );

  return {
    /** Call after rendering, with real (unscaled) seconds. */
    update(dt) {
      pointer();
      elapsed += dt;
      const state = store.getState();
      // Key presses show at once; everything else is sampled.
      if (elapsed >= SAMPLE_SECONDS || ctx.input.forgeOpen !== state.forgeOpen || ctx.input.element !== state.element) {
        elapsed = 0;
        store.sync();
        if (!open && minimap.current) drawMinimap(minimap.current, ctx);
      }
      numbers.update(dt);
    },
    dispose() {
      ctx.events.removeEventListener('damage:dealt', onDamage);
      paused.value = false;
      root.unmount();
      host.remove();
    },
  };
}
