import { PerspectiveCamera } from 'three';
import { expect, test } from 'vitest';
import { project } from './projection';

const camera = new PerspectiveCamera(60, 2, 0.1, 100);
camera.position.set(0, 0, 10);
camera.updateMatrixWorld();

test('projects onto the screen', () => {
  const out = { x: 0, y: 0 };
  expect(project({ x: 0, y: 0, z: 0 }, camera, 800, 400, out)).toBe(true);
  expect(out).toEqual({ x: 400, y: 200 });
  project({ x: 1, y: 1, z: 0 }, camera, 800, 400, out);
  expect(out.x).toBeGreaterThan(400);
  expect(out.y).toBeLessThan(200);
});

test('rejects points behind the camera', () => {
  expect(project({ x: 0, y: 0, z: 20 }, camera, 800, 400, { x: 0, y: 0 })).toBe(false);
  expect(project({ x: 0, y: 0, z: 10 }, camera, 800, 400, { x: 0, y: 0 })).toBe(false);
});
