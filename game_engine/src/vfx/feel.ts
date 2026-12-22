// Hit-stop and camera shake from `camera:impulse`. Overlapping impulses take the maximum, never the sum.
import { Vector3 } from 'three';
import type { GameEvents } from '../config/contracts';

const MAX_HIT_STOP = 0.1;
const DECAY = 11;
const AMPLITUDE = 0.32;

export function createFeel(reducedMotion: () => boolean) {
  let stop = 0;
  let shake = 0;
  let time = 0;
  const offset = new Vector3();
  return {
    /** Add to the camera position for one render only, so it can never drift. */
    offset,
    impulse({ hitStopSeconds, shake: strength }: GameEvents['camera:impulse']) {
      stop = Math.max(stop, Math.min(MAX_HIT_STOP, hitStopSeconds));
      if (!reducedMotion()) shake = Math.max(shake, Math.min(1, strength));
    },
    /** Takes the real frame time and returns how much game time passes. */
    advance(dt: number): number {
      const frozen = Math.min(stop, dt);
      stop -= frozen;
      time += dt;
      shake *= Math.exp(-DECAY * dt);
      if (shake < 0.01 || reducedMotion()) shake = 0;
      offset.set(Math.sin(time * 71), Math.sin(time * 93 + 1.7), Math.sin(time * 59 + 4.1) * 0.4)
        .multiplyScalar(shake * AMPLITUDE);
      return dt - frozen;
    },
  };
}
