import { expect, test } from 'vitest';
import { FINGERS, readFingers, readRoot } from './fingers';
import type { Point } from './gestures';
import { HAGRID, handPoints } from './handPhotos';

// World landmarks, in millimetres, that the game's hand model found in MediaPipe's own test photos.
const PHOTOS = {
  fist: [[-8, 82, 3], [27, 62, -11], [50, 35, -18], [50, 5, -30], [16, -7, -32], [29, -2, 1], [35, -18, -20], [34, -6, -26], [29, 11, -10], [2, -5, 6], [11, -20, -27], [14, 7, -35], [14, 12, -4], [-20, -1, 0], [-10, -9, -29], [-5, 13, -34], [-2, 22, -12], [-39, 12, -8], [-31, 1, -23], [-18, 14, -33], [-24, 22, -24]],
  thumbUp: [[68, 31, 55], [63, -4, 21], [55, -39, 11], [36, -69, 3], [19, -87, 7], [4, -28, -4], [-3, -24, -34], [8, -19, -33], [26, -14, -4], [-4, -4, 2], [-11, -3, -36], [17, 3, -36], [20, -3, 4], [-6, 17, 4], [-10, 17, -29], [14, 19, -26], [21, 14, 1], [1, 44, 7], [-10, 39, -16], [7, 36, -29], [13, 39, -12]],
  pointing: [[17, 86, 36], [42, 57, 20], [50, 32, 2], [43, 9, -25], [16, 5, -37], [24, -14, 4], [25, -41, -3], [26, -62, -10], [23, -80, -32], [1, -6, 5], [8, -17, -30], [18, 9, -37], [14, 18, -11], [-18, 6, -3], [-10, 5, -35], [4, 28, -33], [4, 36, -8], [-32, 30, -9], [-24, 22, -28], [-8, 32, -32], [-13, 39, -17]],
  victory: [[13, 92, 11], [37, 64, -10], [40, 37, -29], [19, 12, -49], [-13, 1, -44], [26, -8, -6], [28, -38, -10], [30, -60, -15], [27, -78, -33], [1, -5, 6], [-2, -45, -4], [-9, -66, -22], [-9, -89, -37], [-18, 4, 5], [-22, -10, -24], [-13, 8, -38], [0, 27, -37], [-35, 22, 0], [-36, 11, -17], [-24, 19, -28], [-14, 34, -26]],
  open: [[13, 61, 40], [-13, 44, 31], [-24, 26, 28], [-40, 4, 19], [-62, -9, 10], [-14, 0, 0], [-22, -20, -4], [-29, -40, 0], [-37, -63, 9], [-2, -1, -1], [-3, -29, -3], [-8, -56, -2], [-16, -86, 7], [7, -2, -1], [10, -20, 0], [14, -49, 1], [12, -72, 7], [14, 9, 10], [26, -9, 9], [33, -32, 7], [33, -48, 11]],
  openOther: [[10, -43, 32], [-7, -23, 25], [-21, -10, 22], [-32, -6, 18], [-48, 5, 9], [1, 11, -2], [-5, 11, -4], [-16, 30, 4], [-20, 52, 8], [2, 2, -1], [3, 12, 1], [6, 44, 6], [-1, 69, 19], [-2, -6, 0], [10, 5, 4], [18, 32, 8], [16, 56, 13], [5, -13, 9], [16, 0, 10], [27, 22, 10], [30, 40, 8]],
} satisfies Record<string, Point[]>;

test.each([
  ['fist', []],
  ['thumbUp', ['thumb']],
  ['pointing', ['index']],
  ['victory', ['index', 'middle']],
  ['open', [...FINGERS]],
  ['openOther', [...FINGERS]],
] as const)('the straight fingers in the photo "%s"', (photo, straight) => {
  const state = readFingers(PHOTOS[photo])!;
  expect(FINGERS.filter((f) => state[f])).toEqual(straight);
  expect(state.pinch).toBe(false);
});

test('touching the thumb to a half-bent index finger is a pinch', () => {
  const hand: Point[] = [...PHOTOS.open];
  const [x, y, z] = hand[5];
  // The index finger arches forward from its knuckle, and the thumb meets its tip.
  hand[6] = [x, y - 35, z - 20];
  hand[7] = [x, y - 35, z - 45];
  hand[8] = [x, y - 20, z - 62];
  hand[4] = [x + 5, y - 15, z - 60];
  expect(readFingers(hand)).toMatchObject({ pinch: true, middle: true, ring: true, pinky: true });
});

test('unusable landmarks give nothing', () => {
  expect(readFingers([])).toBeNull();
  expect(readFingers(Array.from({ length: 21 }, () => [0, 0, 0] as const))).toBeNull();
  expect(readFingers(Array.from({ length: 21 }, () => [NaN, 0, 0] as const))).toBeNull();
});


test.each(HAGRID)('the root in a photo of "%s" is %s', (_, root, numbers) => {
  expect(String(readRoot(handPoints(numbers)))).toBe(root);
});

test.each([
  ['fist', 'stone'], ['pointing', 'needle'], ['victory', 'fork'], ['open', 'leaf'], ['openOther', 'leaf'], ['thumbUp', null],
] as const)('the root in the photo "%s" is %s', (photo, root) => {
  expect(readRoot(PHOTOS[photo])).toBe(root);
});

test('unusable landmarks are no root', () => {
  expect(readRoot([])).toBeNull();
  expect(readRoot(Array.from({ length: 21 }, () => [0, 0, 0] as const))).toBeNull();
  expect(readRoot(PHOTOS.open.map(([x, y], i) => [x, y, i === 7 ? NaN : 0] as const))).toBeNull();
});
