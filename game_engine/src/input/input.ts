import type { InputState } from '../config/contracts';
import { ELEMENTS, type ElementId } from '../config/elements';

const ELEMENT_KEYS = Object.keys(ELEMENTS) as ElementId[]; // keys 1-7, in palette order
const SENSITIVITY = 0.0025;
const CHARGE_SECONDS = 1.2;

export interface InputHandlers {
  /** Left button released; charge is 0..1. */
  cast(charge: number): void;
  /** C pressed. */
  camera?(): void;
}

/** Mouse and keyboard bindings from docs/ARCHITECTURE.md. */
export function createInput(target: HTMLElement, handlers: InputHandlers, yaw = 0, pitch = 0.22) {
  const state: InputState = {
    moveX: 0, moveY: 0, jump: false, yaw, pitch, element: 'fire', barrier: false, forgeOpen: false,
  };
  const held = new Set<string>();
  let chargeStart: number | null = null;
  const abort = new AbortController();
  const { signal } = abort;
  const locked = () => document.pointerLockElement === target;
  // Some browsers and embedded views refuse pointer lock; the mouse must still play the game.
  let refused = false;

  const move = () => {
    const axis = (plus: string, minus: string) => Number(held.has(plus)) - Number(held.has(minus));
    state.moveX = axis('KeyD', 'KeyA');
    state.moveY = axis('KeyW', 'KeyS');
    state.jump = held.has('Space');
  };
  const release = () => {
    held.clear();
    chargeStart = null;
    state.barrier = false;
    move();
  };

  addEventListener('keydown', (e) => {
    if (e.code === 'Tab' || (e.code === 'Space' && !state.forgeOpen)) e.preventDefault();
    if (e.code === 'Tab' && !e.repeat && !e.shiftKey) {
      state.forgeOpen = !state.forgeOpen;
      release(); // no charge or walking carries through the Forge
    }
    const digit = /^Digit([1-7])$/.exec(e.code);
    if (digit) state.element = ELEMENT_KEYS[Number(digit[1]) - 1];
    if (state.forgeOpen) return; // keys belong to the Forge
    if (e.code === 'KeyC' && !e.repeat && !e.metaKey && !e.ctrlKey) handlers.camera?.();
    held.add(e.code);
    move();
  }, { signal });
  addEventListener('keyup', (e) => {
    held.delete(e.code);
    move();
  }, { signal });
  addEventListener('blur', release, { signal });
  target.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
  target.addEventListener('mousedown', (e) => {
    if (!locked()) {
      // The first click only captures the mouse, so it does not dig a crater.
      void Promise.resolve(target.requestPointerLock()).catch((error) => {
        if (!refused) console.warn('Mouse capture was refused; playing without it.', error);
        refused = true;
      });
      if (!refused) return;
    }
    if (e.button === 0) chargeStart = performance.now();
    if (e.button === 2) state.barrier = true;
  }, { signal });
  addEventListener('mouseup', (e) => {
    if (e.button === 2) state.barrier = false;
    if (e.button === 0 && chargeStart !== null) {
      handlers.cast(charge()!);
      chargeStart = null;
    }
  }, { signal });
  addEventListener('mousemove', (e) => {
    if (state.forgeOpen || (!locked() && !refused)) return;
    state.yaw -= e.movementX * SENSITIVITY;
    state.pitch = Math.min(1.2, Math.max(-0.6, state.pitch + e.movementY * SENSITIVITY));
  }, { signal });
  document.addEventListener('pointerlockchange', () => {
    if (locked()) refused = false;
    else release();
  }, { signal });

  /** Charge of a held left button, or null. */
  const charge = () => (chargeStart === null ? null : Math.min(1, (performance.now() - chargeStart) / 1000 / CHARGE_SECONDS));
  return { state, charge, dispose: () => abort.abort() };
}
