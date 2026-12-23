import { expect, test } from 'vitest';
import type { DeliveryId, PoseMessage } from '../config/contracts';
import { createGestures, type Frame, type Point } from './gestures';
import { HAGRID, handPoints } from './handPhotos';
import { createPoseBridge } from './pose';
import { createWeave } from './weave';
import type { Root } from './weaveTypes';

// Whole casts, from landmarks to the spell, wired as in main.ts. Hands have the real shapes of handPhotos.ts.
interface Hand { at: Point; shape: Root }
const photo = (shape: Root) => handPoints(HAGRID.findLast(([, root]) => root === shape)![2]);
const HANG: Hand = { at: [0.65, -1.5, 0], shape: 'stone' };
const LOOM: Point = [0.79, 0.15, -0.84];
const AHEAD: Point = [0.5, 0.05, -1.55];

/** `x` counts outward for either hand. */
function frame(t: number, left: Hand, right: Hand): Frame {
  const pose: [number, number, number, number][] = Array.from({ length: 33 }, () => [0, 0, 0, 0]);
  const image: [number, number][] = Array.from({ length: 33 }, () => [0, 0]);
  const put = (i: number, [x, y, z]: Point) => {
    pose[i] = [-x * 0.38, -y * 0.38, z * 0.38, 0.99];
    image[i] = [0.67 - x * 0.19, 0.5 - y * 0.19];
  };
  put(0, [0, 0.7, -0.3]);
  const hands = ([[left, -1, 11], [right, 1, 12]] as const).map(([{ at: [x, y, z], shape }, out, shoulder]) => {
    const straight = Math.hypot(x - 0.5, y, z) > 1.45;
    put(shoulder, [0.5 * out, 0, 0]);
    put(shoulder + 2, [((0.5 + x) / 2 + (straight ? 0 : 0.2)) * out, y / 2 - (straight ? 0 : 0.6), z / 2]);
    put(shoulder + 4, [x * out, y, z]);
    // The last photo of each shape is of a right hand, palm to the camera.
    const points = photo(shape).map(([px, py, pz]): Point => [px * out / 1000, py / 1000, pz / 1000]);
    return { image: points.map(() => image[shoulder + 4]), points };
  });
  return { t, pose, image, hands };
}

function player(ms: number) {
  const casts: [DeliveryId, string | null, ...string[]][] = [];
  const weave = createWeave(() => new Proxy({} as never, { get: () => 3 }));
  const gestures = createGestures();
  let t = 0;
  const take = (delivery: DeliveryId) => {
    const { element, modifiers } = weave.release(delivery, t);
    casts.push([delivery, element, ...modifiers]);
  };
  const bridge = createPoseBridge({
    onCast: take, onBarrier: (on) => { if (on) take('BARRIER'); }, onCharge() {},
  }, { server: false });
  let [left, right] = [HANG, HANG];
  const self = {
    casts,
    to(nextLeft: Hand, nextRight: Hand, move: number, hold: number) {
      const steps = Math.max(1, Math.round(move / ms));
      const between = (a: Hand, b: Hand, k: number): Hand =>
        ({ at: a.at.map((v, i) => v + (b.at[i] - v) * k) as unknown as Point, shape: k < 0.5 ? a.shape : b.shape });
      for (let i = 1; i <= steps + Math.ceil(hold / ms); i++) {
        const k = Math.min(1, i / steps);
        const now = frame(t += ms, between(left, nextLeft, k), between(right, nextRight, k));
        weave.step(now);
        bridge.feed(gestures(now) as PoseMessage);
      }
      [left, right] = [nextLeft, nextRight];
      return self;
    },
    end() {
      self.to(HANG, HANG, 500, 900);
      bridge.dispose();
      return casts;
    },
  };
  return self.to(HANG, HANG, ms, 400);
}
const loom = (shape: Root): Hand => ({ at: LOOM, shape });
const push = (shape: Root): Hand => ({ at: AHEAD, shape });

test.each([33, 66, 125])('the sentence of docs/MAGIC.md, with a camera frame every %i ms', (ms) => {
  const p = player(ms).to(loom('needle'), HANG, 400, 500).to(loom('needle'), loom('wave'), 400, 500)
    .to(loom('needle'), loom('thread'), 100, 600).to(loom('needle'), push('leaf'), 300, 500);
  expect(p.end()).toEqual([['BEAM', 'fire', 'SPLIT_3', 'HOMING_ARC']]);
});

test.each([33, 66, 125])('both hands may form roots at once, with a camera frame every %i ms', (ms) => {
  const p = player(ms).to(loom('leaf'), loom('horns'), 400, 600).to(loom('leaf'), push('stone'), 300, 500);
  expect(p.end()).toEqual([['LANCE', 'wind', 'GRAVITY_VORTEX']]);
});

test('a cast without roots has no element or knots of its own', () => {
  expect(player(33).to(HANG, push('leaf'), 350, 500).end()).toEqual([['BEAM', null]]);
});
