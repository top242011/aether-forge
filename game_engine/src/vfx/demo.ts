// Stand-in casting until the spell system (Phase 3) replaces this file.
// Hold left mouse to charge, release to fire: an arrow, or the Zoltraak beam at full charge.
// Right mouse holds the barrier.
import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import type { GameContext, GameSystem, VfxHandle } from '../config/contracts';
import type { ElementId } from '../config/elements';

const CHARGE_SECONDS = 1.2;
const ARROW_SPEED = 38;
const ARROW_SCALE = 1.5;
const CIRCLE_AHEAD = 2.4;
const CIRCLE_SCALE = 0.62;
const RANGE = 60;
/** Query groups that ignore debris (membership 0x0002). */
const SOLID_ONLY = (0xffff << 16) | 0xfffd;

interface Shot {
  handle: VfxHandle;
  element: ElementId;
  position: Vector3;
  direction: Vector3;
  charge: number;
  travelled: number;
}

export function createDemo(ctx: GameContext, canvas: HTMLElement, view: Vector3) {
  const origin = new Vector3();
  const direction = new Vector3(0, 0, -1);
  const target = new Vector3();
  const at = new Vector3();
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  const shots: Shot[] = [];
  const beams: { handle: VfxHandle; seconds: number }[] = [];
  let charging: { element: ElementId; circle: VfxHandle; bow: VfxHandle; seconds: number } | null = null;
  let barrier: { element: ElementId; handle: VfxHandle } | null = null;

  const cast = (from: Vector3, along: Vector3, reach: number): number | null => {
    ray.origin = from;
    ray.dir = along;
    const hit = ctx.physics.castRay(ray, reach, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC, SOLID_ONLY);
    return hit ? hit.timeOfImpact : null;
  };

  /** Bow position beside the mage, pointing at what is under the crosshair. */
  const aim = () => {
    const { yaw } = ctx.input;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    origin.set(view.x - cos * 1.7 - sin * 1.1, view.y + 1.9, view.z + sin * 1.7 - cos * 1.1);
    ctx.camera.getWorldDirection(target);
    const distance = cast(ctx.camera.position, target, RANGE) ?? RANGE;
    target.multiplyScalar(distance).add(ctx.camera.position);
    direction.subVectors(target, origin).normalize();
  };

  const strike = (element: ElementId, point: Vector3, radius: number, depth: number, shake: number) => {
    const position = point.clone();
    ctx.vfx.burst('impact', element, position, radius * 0.8);
    ctx.events.dispatchEvent({ type: 'terrain:impact', position, radius, depth, element });
    ctx.events.dispatchEvent({ type: 'camera:impulse', hitStopSeconds: 0.05, shake });
  };

  const stopCharging = () => {
    charging?.circle.release();
    charging?.bow.release();
    charging = null;
  };

  const abort = new AbortController();
  const { signal } = abort;
  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || charging) return;
    aim();
    const { element } = ctx.input;
    at.copy(origin).addScaledVector(direction, CIRCLE_AHEAD);
    charging = {
      element,
      circle: ctx.vfx.attach('circle', element, at, direction, CIRCLE_SCALE),
      bow: ctx.vfx.attach('bow', element, origin, direction, 1),
      seconds: 0,
    };
  }, { signal });
  addEventListener('mouseup', (e) => {
    if (e.button === 0) stopCharging();
  }, { signal });
  addEventListener('blur', stopCharging, { signal });

  const system: GameSystem & { cast(charge: number): void } = {
    /** Left button released; charge is 0..1. */
    cast(charge) {
      aim();
      const { element } = ctx.input;
      if (charge >= 0.95) {
        const hit = cast(origin, direction, RANGE);
        const length = hit ?? RANGE;
        const handle = ctx.vfx.attach('beam', element, origin, direction, length);
        beams.push({ handle, seconds: 0.7 });
        if (hit !== null) strike(element, at.copy(origin).addScaledVector(direction, hit), 3.2, 1.8, 0.8);
      } else {
        shots.push({
          handle: ctx.vfx.attach('arrow', element, origin, direction, ARROW_SCALE),
          element, charge, travelled: 0, position: origin.clone(), direction: direction.clone(),
        });
      }
    },
    update(dt) {
      aim();
      const { element } = ctx.input;
      if (charging) {
        if (charging.element !== element) {
          stopCharging();
        } else {
          charging.seconds += dt;
          const charge = Math.min(1, charging.seconds / CHARGE_SECONDS);
          // The circle hangs ahead of the bow, so the shot passes through it.
          at.copy(origin).addScaledVector(direction, CIRCLE_AHEAD);
          charging.circle.set(at, direction, CIRCLE_SCALE);
          charging.circle.setCharge(charge);
          charging.bow.set(origin, direction, 1);
          charging.bow.setCharge(charge);
        }
      }

      if (barrier && (!ctx.input.barrier || barrier.element !== element)) {
        barrier.handle.release();
        barrier = null;
      }
      if (ctx.input.barrier) {
        const { yaw } = ctx.input;
        at.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        target.copy(view).addScaledVector(at, 1.8);
        target.y += 1.3;
        barrier ??= { element, handle: ctx.vfx.attach('barrier', element, target, at, 1) };
        barrier.handle.set(target, at, 1);
      }

      for (let i = beams.length - 1; i >= 0; i--) {
        beams[i].seconds -= dt;
        if (beams[i].seconds > 0) continue;
        beams[i].handle.release();
        beams.splice(i, 1);
      }

      for (let i = shots.length - 1; i >= 0; i--) {
        const shot = shots[i];
        const step = ARROW_SPEED * dt;
        if (step <= 0) continue;
        const hit = cast(shot.position, shot.direction, step);
        shot.position.addScaledVector(shot.direction, hit ?? step);
        shot.travelled += step;
        if (hit !== null) {
          strike(shot.element, shot.position, 2 + 1.5 * shot.charge, 0.8 + shot.charge, 0.3 + 0.3 * shot.charge);
        } else if (shot.travelled < RANGE) {
          shot.handle.set(shot.position, shot.direction, ARROW_SCALE);
          continue;
        }
        shot.handle.release();
        shots.splice(i, 1);
      }
    },
    dispose() {
      abort.abort();
      stopCharging();
      barrier?.handle.release();
      for (const { handle } of [...beams, ...shots]) handle.release();
    },
  };
  return system;
}
