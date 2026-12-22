// How the Forge and the game share the keyboard and mouse (src/input/input.ts).
import { afterEach, expect, test, vi } from 'vitest';
import { createInput } from '../input/input';

afterEach(() => vi.unstubAllGlobals());

test('Tab toggles the Forge, which takes the keys and stops movement, casting and aiming', () => {
  const page = new EventTarget();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  const canvas = new EventTarget();
  vi.stubGlobal('document', Object.assign(new EventTarget(), { pointerLockElement: canvas }));
  const cast = vi.fn();
  const { state, dispose } = createInput(canvas as unknown as HTMLElement, { cast });
  const send = (target: EventTarget, type: string, init: object) => {
    const event = Object.assign(new Event(type, { cancelable: true }), init);
    target.dispatchEvent(event);
    return event;
  };
  const key = (code: string, shiftKey = false) => send(page, 'keydown', { code, shiftKey, repeat: false });

  key('KeyW');
  send(canvas, 'mousedown', { button: 0 });
  key('Tab');
  expect(state.forgeOpen).toBe(true);
  expect(state.moveY).toBe(0);
  send(page, 'mouseup', { button: 0 });
  expect(cast).not.toHaveBeenCalled();

  key('KeyW');
  send(page, 'mousemove', { movementX: 100, movementY: 0 });
  expect(state.moveY).toBe(0);
  expect(state.yaw).toBe(0);
  expect(key('Space').defaultPrevented).toBe(false); // Space presses the focused button
  key('Tab', true); // steps back inside the Forge
  expect(state.forgeOpen).toBe(true);
  key('Digit2');
  expect(state.element).toBe('water');

  key('Tab');
  expect(state.forgeOpen).toBe(false);
  dispose();
});
