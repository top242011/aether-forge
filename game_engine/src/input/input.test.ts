import { afterEach, expect, test, vi } from 'vitest';
import { createInput } from './input';

afterEach(() => vi.unstubAllGlobals());

const mouse = (type: string, init: object) => Object.assign(new Event(type), init);

test('clicks still cast and the mouse still aims when pointer lock is refused', async () => {
  const page = new EventTarget();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('document', Object.assign(new EventTarget(), { pointerLockElement: null }));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const canvas = Object.assign(new EventTarget(), { requestPointerLock: () => Promise.reject(new Error('refused')) });
  const cast = vi.fn();
  const input = createInput(canvas as unknown as HTMLElement, { cast });
  const click = async () => {
    canvas.dispatchEvent(mouse('mousedown', { button: 0 }));
    page.dispatchEvent(mouse('mouseup', { button: 0 }));
    await new Promise((done) => setTimeout(done));
  };

  await click(); // only asks for the mouse
  expect(cast).not.toHaveBeenCalled();
  await click();
  expect(cast).toHaveBeenCalledOnce();
  page.dispatchEvent(mouse('mousemove', { movementX: 100, movementY: 0 }));
  expect(input.state.yaw).toBeLessThan(0);
  input.dispose();
});
