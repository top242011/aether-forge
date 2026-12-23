import type { Point } from './gestures';

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
export type Finger = (typeof FINGERS)[number];
export type FingerState = Record<Finger, boolean> & {
  /** The tips of the thumb and the index finger touch. */
  pinch: boolean;
};

/** Landmarks of each finger, from its base to its tip. */
export const JOINTS: Record<Finger, readonly [number, number, number, number]> = {
  thumb: [1, 2, 3, 4], index: [5, 6, 7, 8], middle: [9, 10, 11, 12], ring: [13, 14, 15, 16], pinky: [17, 18, 19, 20],
};
/** Outline of the palm: the wrist, the base of the thumb and the four knuckles. */
export const PALM = [0, 1, 5, 9, 13, 17] as const;

// Measured on photos of real hands: bent fingers gave up to 0.64 and straight ones 0.89 or more.
const STRAIGHT = 0.78;
// A folded thumb stays nearly straight, so what counts is whether it points away from the palm: up to 0.76 or from 0.92.
const THUMB_OUT = 0.85;
const PINCH = 0.25; // gap between the tips, in palm lengths
const PINCH_INDEX = 0.45; // in a fist the tips are close too, but the index finger is curled up: 0.27

/** Which fingers are straight, from the 21 world landmarks of a hand. Null if they are unusable. */
export function readFingers(points: readonly Point[]): FingerState | null {
  if (points.length !== 21 || !points.every((p) => p.every(Number.isFinite))) return null;
  const gap = (a: number, b: number) => Math.hypot(...points[a].map((v, i) => v - points[b][i]));
  const palm = gap(0, 9);
  if (palm < 1e-6) return null;
  /** 1 when straight: the distance from base to tip, over the length along the finger. */
  const straightness = ([a, b, c, d]: readonly number[]) => gap(a, d) / (gap(a, b) + gap(b, c) + gap(c, d));
  const straight = (finger: Finger) => straightness(JOINTS[finger]) > STRAIGHT;
  return {
    thumb: gap(4, 17) / gap(3, 17) > THUMB_OUT,
    index: straight('index'), middle: straight('middle'), ring: straight('ring'), pinky: straight('pinky'),
    pinch: gap(4, 8) / palm < PINCH && straightness(JOINTS.index) > PINCH_INDEX,
  };
}
