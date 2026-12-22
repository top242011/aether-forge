import { Vector3, type Camera } from 'three';
import type { Vec3 } from '../config/contracts';

const point = new Vector3();

/** Writes the screen position of `world` into `out`. False when it is behind the camera. */
export function project(
  world: Vec3, camera: Camera, width: number, height: number, out: { x: number; y: number },
): boolean {
  point.set(world.x, world.y, world.z).applyMatrix4(camera.matrixWorldInverse);
  if (point.z >= 0) return false; // the camera looks down -z
  point.applyMatrix4(camera.projectionMatrix);
  out.x = ((point.x + 1) / 2) * width;
  out.y = ((1 - point.y) / 2) * height;
  return true;
}
