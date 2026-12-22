import { ELEMENTS, type ElementId } from '../config/elements';

const ELEMENT_KEYS = Object.keys(ELEMENTS) as ElementId[]; // keys 1-7, in palette order
const SENSITIVITY = 0.0025;
const CHARGE_SECONDS = 1.2;

export interface InputState {
  moveX: number;
  moveY: number;
  jump: boolean;
  yaw: number;
  pitch: number;
  element: ElementId;
  barrier: boolean;
  forgeOpen: boolean;
}

export interface InputHandlers {
  /** Left button released; charge is 0..1. */
  cast(charge: number): void;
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
    if (e.code === 'Tab' || e.code === 'Space') e.preventDefault();
    if (e.code === 'Tab' && !e.repeat) state.forgeOpen = !state.forgeOpen;
    const digit = /^Digit([1-7])$/.exec(e.code);
    if (digit) state.element = ELEMENT_KEYS[Number(digit[1]) - 1];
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
      void Promise.resolve(target.requestPointerLock()).catch(() => {});
      return;
    }
    if (e.button === 0) chargeStart = performance.now();
    if (e.button === 2) state.barrier = true;
  }, { signal });
  addEventListener('mouseup', (e) => {
    if (e.button === 2) state.barrier = false;
    if (e.button === 0 && chargeStart !== null) {
      handlers.cast(Math.min(1, (performance.now() - chargeStart) / 1000 / CHARGE_SECONDS));
      chargeStart = null;
    }
  }, { signal });
  addEventListener('mousemove', (e) => {
    if (!locked()) return;
    state.yaw -= e.movementX * SENSITIVITY;
    state.pitch = Math.min(1.2, Math.max(-0.6, state.pitch + e.movementY * SENSITIVITY));
  }, { signal });
  document.addEventListener('pointerlockchange', () => {
    if (!locked()) release();
  }, { signal });

  return { state, dispose: () => abort.abort() };
}
