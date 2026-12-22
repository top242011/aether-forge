// `?gallery=<element>`: every effect of one element laid out in front of the player, for screenshots.
import { Vector3 } from 'three';
import type { GameContext, GameSystem, VfxKind } from '../config/contracts';
import { ELEMENTS, type ElementId } from '../config/elements';

/** kind, x, height above the ground, distance ahead, direction, size, speed of the looping flight. */
const HELD: [VfxKind, number, number, number, [number, number, number], number, number][] = [
  ['circle', -7.2, 2.1, 6, [0.2, 0, 1], 1, 0],
  ['bow', -3.3, 2.1, 5, [1, 0.05, 0.3], 1.1, 0],
  ['barrier', 3.6, 1.7, 5, [-0.25, 0, 1], 0.9, 0],
  ['mine', 7.4, 0, 5.5, [0, 1, 0], 1, 0],
  ['arrow', -8.5, 4.6, 9, [1, 0, 0], 1.3, 14],
  ['orb', -3, 4.6, 9, [1, 0, 0], 1.2, 9],
  ['lance', 3.6, 4.6, 9, [1, 0, 0], 1.1, 14],
  ['rain_drop', 9.6, 4.8, 9, [0.25, -1, 0], 1.5, 9],
  ['beam', -7.5, 7.4, 11, [1, 0, 0], 11, 0],
];

export function galleryElement(search: string): ElementId | null {
  const name = new URLSearchParams(search).get('gallery');
  return name && name in ELEMENTS ? (name as ElementId) : null;
}

export function createGallery(ctx: GameContext, element: ElementId, spawn: { x: number; z: number }): GameSystem {
  const place = (x: number, height: number, ahead: number) =>
    new Vector3(spawn.x + x, ctx.world.heightAt(spawn.x + x, spawn.z - ahead) + height, spawn.z - ahead);
  const held = HELD.map(([kind, x, height, ahead, heading, size, speed]) => {
    const base = place(x, height, ahead);
    const direction = new Vector3(...heading).normalize();
    const handle = ctx.vfx.attach(kind, element, base, direction, size);
    handle.setCharge(0.85);
    return { handle, base, direction, size, speed, position: base.clone() };
  });
  const impact = place(-8.5, 0.8, 12);
  const shatter = place(1, 0.2, 11);
  const nova = place(9.5, 1.8, 11);
  let time = 0;
  let cooldown = 0;

  return {
    update(dt) {
      time += dt;
      cooldown -= dt;
      if (cooldown <= 0) {
        cooldown = 1.3;
        ctx.vfx.burst('impact', element, impact, 2);
        ctx.vfx.burst('shatter', element, shatter, 2.6);
        ctx.vfx.burst('nova', element, nova, 2.2);
      }
      for (const { handle, base, direction, size, speed, position } of held) {
        if (!speed) continue;
        position.copy(base).addScaledVector(direction, ((time * speed) % 4) - 2);
        handle.set(position, direction, size);
      }
    },
    dispose() {
      for (const { handle } of held) handle.release();
    },
  };
}
