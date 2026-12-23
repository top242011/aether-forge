import type { Point } from './gestures';
import type { Root } from './weaveTypes';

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

// readRoot asks more than readFingers draws: a finger counts as raised or curled by how much further from the wrist its
// tip is than its middle joint. Tuned on 13 kinds of photo from HaGRID, half of the people kept back for checking.
const RAISED = 1.2;
const CURLED = 1.12; // between the two the finger is neither, as in a relaxed hand
const PINKY_CURLED = 1.2; // the little finger follows a raised ring finger: up to 1.18
// How far the thumb reaches out sideways, in palm lengths: up to 0.2 across the palm, from 0.4 when stretched out.
const THUMB_WIDE = 0.3;
const TOUCH = 0.55; // looser than PINCH, because the model often leaves a gap between touching tips
const TOUCH_INDEX = 1.25; // the index finger bends to meet the thumb

/** The root of docs/MAGIC.md that a hand shows, or null for any other or unclear shape. */
export function readRoot(points: readonly Point[]): Root | null {
  if (points.length !== 21 || !points.every((p) => p.length === 3 && p.every(Number.isFinite))) return null;
  const gap = (a: number, b: number) => Math.hypot(...points[a].map((v, i) => v - points[b][i]));
  const palm = gap(0, 9);
  const across = gap(5, 17);
  if (palm < 1e-6 || across < 1e-6) return null;
  // From the knuckle of the little finger towards that of the index finger, so it holds for both hands.
  const thumb = points[4].reduce((sum, v, i) => sum + (v - points[2][i]) * (points[5][i] - points[17][i]), 0);
  const wide = thumb / across / palm > THUMB_WIDE;
  const reach = (finger: Finger) => gap(0, JOINTS[finger][3]) / gap(0, JOINTS[finger][1]);
  const fingers = (['index', 'middle', 'ring', 'pinky'] as const).map((finger) => {
    const r = reach(finger);
    return r > RAISED ? '1' : r < (finger === 'pinky' ? PINKY_CURLED : CURLED) ? '0' : '?';
  }).join('');
  if (fingers.endsWith('111') && gap(4, 8) / palm < TOUCH && reach('index') < TOUCH_INDEX) return 'thread';
  switch (fingers) {
    case '0000': return wide ? null : 'stone'; // else a thumb up
    case '1000': return 'needle';
    case '1100': return wide ? 'wave' : 'fork'; // thumb, index and middle is the other common way to show three
    case '1110': return 'wave';
    case '1111': return wide ? 'leaf' : null; // else four fingers, or three with the little one misread
    case '1001': return 'horns';
    case '0001': return wide ? 'link' : null;
    default: return null;
  }
}
