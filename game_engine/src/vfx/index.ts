import type { Vector3 } from 'three';
import type { GameContext, GameEvents, GameSystem, VfxApi } from '../config/contracts';
import { createDraw } from './draw';
import { createFeel } from './feel';
import { ElementFXManager } from './manager';

export { createPost } from './post';

export interface VfxSystem extends GameSystem, VfxApi {
  /** Call once per frame with real time; returns game time (0 during hit-stop). */
  advance(dt: number): number;
  /** Camera shake for this frame. */
  readonly shakeOffset: Vector3;
  readonly manager: ElementFXManager;
}

const prefersReducedMotion = () => {
  const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  return () => query?.matches ?? false;
};

export function createVfxSystem(ctx: Omit<GameContext, 'vfx'>): VfxSystem {
  const manager = new ElementFXManager();
  const draw = createDraw(ctx.scene);
  const feel = createFeel(prefersReducedMotion());
  const ground = (x: number, z: number) => ctx.world.heightAt(x, z);
  let time = 0;

  const onReaction = ({ reaction, position }: GameEvents['reaction:triggered']) => manager.react(reaction, position);
  const onImpulse = (impulse: GameEvents['camera:impulse']) => feel.impulse(impulse);
  ctx.events.addEventListener('reaction:triggered', onReaction);
  ctx.events.addEventListener('camera:impulse', onImpulse);

  return {
    manager,
    shakeOffset: feel.offset,
    advance: (dt) => feel.advance(dt),
    attach: (kind, element, position, direction, scale) => manager.attach(kind, element, position, direction, scale),
    burst: (kind, element, position, radius) => manager.burst(kind, element, position, radius),
    /** Call after the camera has moved for this frame. */
    update(dt) {
      time += dt;
      manager.update(dt);
      draw.begin(time, ctx.camera.position, ctx.camera.quaternion);
      manager.draw(draw, time, ground);
      draw.end();
    },
    dispose() {
      ctx.events.removeEventListener('reaction:triggered', onReaction);
      ctx.events.removeEventListener('camera:impulse', onImpulse);
      manager.clear();
      draw.dispose();
    },
  };
}
