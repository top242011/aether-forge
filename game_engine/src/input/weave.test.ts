import { expect, test } from 'vitest';
import type { ModifierId } from '../config/contracts';
import type { Frame, Point, Side } from './gestures';
import { createWeave } from './weave';
import { NO_WEAVE, ROOTS, type Root, type WeaveState } from './weaveTypes';

// Synthetic people in contract axes and shoulder widths, as in gestures.test.ts.
type Shape = Root | 'relaxed' | null; // null: the model does not find the hand
interface Limb { wrist: Point; bent?: boolean; hand: Shape }
type Person = Record<Side, Limb>;
const REST: Person = {
  left: { wrist: [-0.65, -1.5, 0], hand: 'relaxed' }, right: { wrist: [0.65, -1.5, 0], hand: 'relaxed' },
};
const loom = (side: Side, hand: Shape): Limb => ({ wrist: [side === 'left' ? -0.8 : 0.8, 0.1, -0.5], bent: true, hand });
const L = (hand: Shape, right: Limb = REST.right): Person => ({ left: loom('left', hand), right });
const R = (hand: Shape, left: Limb = REST.left): Person => ({ left, right: loom('right', hand) });
const PUSH: Person = { ...REST, right: { wrist: [0.55, 0, -1.55], hand: 'leaf' } };

/** Which of the thumb and the four fingers are out. */
const OUT: Record<Root, string> = {
  stone: '00000', needle: '01000', fork: '01100', wave: '01110', leaf: '11111', thread: '00111', horns: '01001',
  link: '10001',
};
function handPoints(shape: Root | 'relaxed', side: Side): Point[] {
  const toThumb = side === 'left' ? -1 : 1;
  const points: Point[] = Array.from({ length: 21 }, () => [0, 90, 0]);
  const put = (from: number, row: [number, number, number][]) => row.forEach(([x, y, z], i) => {
    points[from + i] = [x * toThumb, y, z];
  });
  const out = shape === 'relaxed' ? '11111' : OUT[shape];
  put(1, [[25, 70, 0], [35, 50, 0]]);
  put(3, out[0] === '1' ? [[60, 30, 0], [85, 15, 0]] : [[25, 25, -20], [5, 15, -30]]);
  [30, 10, -10, -30].forEach((x, i) => {
    put(5 + i * 4, out[i + 1] === '1' ? [[x, 0, 0], [x, -40, 0], [x, -65, 0], [x, -85, 0]]
      : [[x, 0, 0], [x, -25, -25], [x, 0, -45], [x, 20, -30]]);
  });
  if (shape === 'thread') {
    put(4, [[45, -20, -45]]);
    put(6, [[30, -35, -20], [32, -30, -45], [40, -15, -50]]);
  }
  // Hanging hands point down.
  return shape === 'relaxed' ? points.map(([x, y, z]) => [x, -y, z]) : points;
}

function frame(person: Person, t: number): Frame {
  const pose: [number, number, number, number][] = Array.from({ length: 33 }, () => [0, 0, 0, 0]);
  const image: [number, number][] = Array.from({ length: 33 }, () => [0, 0]);
  const hands: Frame['hands'][number][] = [];
  const put = (i: number, [x, y, z]: Point) => {
    pose[i] = [-x * 0.38, -y * 0.38, z * 0.38, 0.99];
    image[i] = [0.67 - x * 0.19, 0.5 - y * 0.19];
  };
  put(0, [0, 0.7, -0.3]);
  for (const [side, x, shoulder] of [['left', -0.5, 11], ['right', 0.5, 12]] as const) {
    const { wrist, bent, hand } = person[side];
    put(shoulder, [x, 0, 0]);
    put(shoulder + 2, [(x + wrist[0]) / 2, wrist[1] / 2 - (bent ? 0.6 : 0), wrist[2] / 2]);
    put(shoulder + 4, wrist);
    if (hand) hands.push({ image: Array(21).fill(image[shoulder + 4]), points: handPoints(hand, side) });
  }
  return { t, pose, image, hands };
}

function run(owned: Partial<Record<ModifierId, number>> | null = null, ms = 33) {
  const each = owned ? 0 : 9;
  const have: Record<ModifierId, number> = {
    SPLIT_3: each, PIERCE_ARMOR: each, HOMING_ARC: each, BOUNCE_2: each, GIGANTIFY: each, DELAY_NOVA: each,
    GRAVITY_VORTEX: each, CHAIN_CATALYST: each, ...owned,
  };
  const weave = createWeave(() => have);
  let t = 1000;
  let state: WeaveState = NO_WEAVE;
  const self = {
    weave,
    hold(person: Person, lasting = 450, change: (f: Frame, i: number) => Frame = (f) => f) {
      for (let i = 0, end = t + lasting; t < end; i++) state = weave.step(change(frame(person, t += ms), i));
      return self;
    },
    /** Right roots one after another. */
    knot: (...roots: Root[]) => roots.reduce((r, root) => r.hold(R(root)).hold(R('relaxed'), 300), self),
    release: (delivery: Parameters<typeof weave.release>[0]) => weave.release(delivery, t),
    state: () => state,
  };
  return self;
}

test('each hand reads every root in its own way', () => {
  for (const root of ROOTS) {
    expect(run().hold(L(root)).state()).toMatchObject({ knots: [] });
    expect(run().hold(R(root)).state()).toMatchObject({ element: null });
  }
  expect(ROOTS.map((root) => run().hold(L(root)).state().element))
    .toEqual(['earth', 'fire', 'lightning', 'water', 'wind', 'ice', 'gravity', null]);
  expect(ROOTS.flatMap((root) => run().hold(R(root)).state().knots)).toEqual(['DELAY_NOVA', 'PIERCE_ARMOR', 'BOUNCE_2',
    'SPLIT_3', 'GIGANTIFY', 'HOMING_ARC', 'GRAVITY_VORTEX', 'CHAIN_CATALYST']);
});

test.each([33, 100, 200])('needle, wave, thread and a push of the palm, at %i ms a frame', (ms) => {
  const slow = ms > 100 ? 2 : 1;
  const r = run(null, ms).hold(REST).hold(L('needle'), 450 * slow).hold(R('wave'), 450 * slow).hold(R('thread'), 450 * slow);
  expect(r.state()).toEqual({
    forming: { left: null, right: null }, element: 'fire', knots: ['SPLIT_3', 'HOMING_ARC'], refused: null,
  });
  r.hold(R('leaf'), 100).hold(PUSH, 250);
  expect(r.release('BEAM')).toEqual({ element: 'fire', modifiers: ['SPLIT_3', 'HOMING_ARC'] });
  expect(r.hold(PUSH, 300).state()).toEqual(NO_WEAVE);
  expect(r.release('BEAM')).toEqual({ element: null, modifiers: [] });
});

test('both hands may form roots at once', () => {
  expect(run().hold(L('wave', loom('right', 'fork'))).state()).toMatchObject({ element: 'water', knots: ['BOUNCE_2'] });
});

test('a root is forming until it counts, and not after that while it is still held', () => {
  const both = L('needle', loom('right', 'wave'));
  const r = run().hold(both, 150);
  expect(r.state()).toEqual({ ...NO_WEAVE, forming: { left: 'needle', right: 'wave' } });
  const counted = r.hold(both, 200).state();
  expect(counted).toMatchObject({ forming: { left: null, right: null }, element: 'fire', knots: ['SPLIT_3'] });
  expect(r.hold(both, 2000).state()).toBe(counted); // the very same object
  expect(r.hold(L('needle', loom('right', 'fork')), 100).state().forming).toEqual({ left: null, right: 'fork' });
});

test('the shape of the hand in a release is no root when it was formed just before', () => {
  const push = run().hold(L('needle')).hold(R('wave')).hold(R('leaf'), 300);
  expect(push.state().knots).toEqual(['SPLIT_3', 'GIGANTIFY']);
  expect(push.hold(PUSH, 250).release('BEAM')).toEqual({ element: 'fire', modifiers: ['SPLIT_3'] });

  const palms = L('leaf', loom('right', 'leaf'));
  const barrier = run().hold(L('horns')).hold(palms, 350);
  expect(barrier.state()).toMatchObject({ element: 'wind', knots: ['GIGANTIFY'] });
  expect(barrier.release('BARRIER')).toEqual({ element: 'gravity', modifiers: [] });
  expect(barrier.hold(palms, 2000).state()).toEqual(NO_WEAVE); // still holding the barrier up

  const quick = run().hold(palms, 150); // cast before the palms could count
  quick.release('BARRIER');
  expect(quick.hold(palms, 2000).state()).toEqual(NO_WEAVE);

  const other = run().hold(R('leaf'), 300);
  expect(other.release('LANCE').modifiers).toEqual(['GIGANTIFY']);
  const early = run().hold(R('leaf')).hold(R('fork')).hold(R('leaf'), 60).hold(PUSH, 250);
  expect(early.release('BEAM').modifiers).toEqual(['GIGANTIFY', 'BOUNCE_2']);
});

test('the same knot twice needs the hand to change or to leave the loom', () => {
  expect(run().hold(R('wave'), 3000).state().knots).toEqual(['SPLIT_3']);
  expect(run().hold(R('wave')).hold(R('relaxed'), 300).hold(R('wave')).state().knots).toEqual(['SPLIT_3', 'SPLIT_3']);
  expect(run().hold(R('wave')).hold(REST, 300).hold(R('wave')).state().knots).toEqual(['SPLIT_3', 'SPLIT_3']);
  const flicker = run().hold(R('wave')).hold(R('fork'), 30).hold(R('wave')).hold(R(null), 300).hold(R('wave'));
  expect(flicker.state().knots).toEqual(['SPLIT_3']);
});

test('knots need as many modifiers as are owned', () => {
  const r = run({ SPLIT_3: 1 }).knot('wave').hold(R('wave'));
  expect(r.state()).toMatchObject({ knots: ['SPLIT_3'], refused: 'SPLIT_3' });
  expect(r.hold(R('relaxed'), 300).state().refused).toBeNull();
  expect(r.hold(R('horns')).state()).toMatchObject({ knots: ['SPLIT_3'], refused: 'GRAVITY_VORTEX' });
});

test('a fourth knot is ignored', () => {
  expect(run().knot('wave', 'thread', 'wave', 'fork').state())
    .toMatchObject({ knots: ['SPLIT_3', 'HOMING_ARC', 'SPLIT_3'], refused: null });
});

test('knots fade together six seconds after the last one, and the element stays', () => {
  const r = run().hold(L('needle')).hold(R('wave')).hold(R('relaxed'), 3000).hold(R('fork')).hold(R('relaxed'), 5000);
  expect(r.state().knots).toEqual(['SPLIT_3', 'BOUNCE_2']);
  expect(r.hold(R('relaxed'), 1200).state()).toMatchObject({ element: 'fire', knots: [] });
});

test('lowering both hands for a second drops the knots', () => {
  const r = run().hold(L('needle', loom('right', 'wave'))).hold(REST, 800);
  expect(r.state().knots).toEqual(['SPLIT_3']);
  expect(r.hold(REST, 400).state()).toMatchObject({ element: 'fire', knots: [] });
  expect(run().hold(R('wave')).hold(L('relaxed'), 3000).state().knots).toEqual(['SPLIT_3']); // one hand is still up
});

test('holding and drawing a bow chooses nothing', () => {
  const draw: Person = {
    left: { wrist: [-0.6, 0.1, -1.55], hand: 'stone' }, right: { wrist: [0.15, 0.5, -0.15], bent: true, hand: 'stone' },
  };
  expect(run().hold(draw, 3000).state()).toEqual(NO_WEAVE);
  // The drawing hand beside the shoulder, as when the bow is drawn to the ear.
  expect(run().hold({ ...draw, right: loom('right', 'stone') }, 3000).state()).toEqual(NO_WEAVE);
});

test('losing the body or the hands for a moment changes nothing', () => {
  const gone = (f: Frame, i: number): Frame => (i % 5 === 2 ? { ...f, pose: null, image: null, hands: [] } : f);
  expect(run().hold(R('wave'), 450, gone).state().knots).toEqual(['SPLIT_3']);
  const r = run().hold(R('wave')).hold(R('fork'), 100);
  expect(r.state().forming.right).toBe('fork');
  r.hold(R('fork'), 400, (f) => ({ ...f, pose: null, image: null, hands: [] }));
  expect(r.state()).toEqual({ ...NO_WEAVE, knots: ['SPLIT_3'] });
  expect(r.hold(REST, 6000, (f) => ({ ...f, pose: null })).state().knots).toEqual([]);
});

test('repeated readings of the hands are no further evidence', () => {
  expect(run().hold(R('wave'), 600, (f, i) => ({ ...f, repeated: i > 0 })).state().knots).toEqual([]);
  expect(run().hold(R('wave'), 600, (f, i) => ({ ...f, repeated: i % 4 > 0 })).state().knots).toEqual(['SPLIT_3']);
});

test('malformed frames are survived', () => {
  const nan = [NaN, NaN, NaN, NaN] as const;
  const broken: ((f: Frame) => Frame)[] = [
    (f) => ({ ...f, pose: f.pose!.map(() => nan) }),
    (f) => ({ ...f, pose: f.pose!.slice(0, 5) }),
    (f) => ({ ...f, image: [] }),
    (f) => ({ ...f, image: f.image!.map(() => [NaN, NaN] as const) }),
    (f) => ({ ...f, hands: [{ image: [], points: [] }] }),
    (f) => ({ ...f, hands: f.hands.map((h) => ({ ...h, points: h.points.map(() => [NaN, 0, 0] as const) })) }),
    (f) => ({ ...f, t: NaN }),
  ];
  for (const change of broken) {
    const r = run().hold(R('wave'));
    expect(r.hold(R('fork'), 500, change).state().knots).toEqual(['SPLIT_3']);
    expect(r.hold(R('fork')).state().knots).toEqual(['SPLIT_3', 'BOUNCE_2']);
  }
});

test('a minute of ordinary arm motion ties no knots', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const shapes = ['stone', 'leaf', 'needle', 'relaxed'] as const;
  // Where hands rest: hanging, on the hips, at the chin, folded, on the head.
  const places: Point[] = [[0.65, -1.5, 0], [0.75, -1, -0.1], [0.1, 0.45, -0.4], [0.05, -0.6, -0.4], [0.3, 1.2, -0.1]];
  const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const r = run();
  let from = places[0];
  for (let i = 0; i < 60; i++) {
    const [to, hand] = [pick(places), pick(shapes)];
    for (let k = 1; k <= 15; k++) {
      const [x, y, z] = to.map((v, a) => from[a] + ((v - from[a]) * k) / 15);
      r.hold({ left: { wrist: [-x, y, z], bent: true, hand }, right: { wrist: [x, y, z], bent: true, hand } }, 33);
      expect(r.state()).toMatchObject({ knots: [], element: null });
    }
    r.hold({ left: { wrist: [-to[0], to[1], to[2]], bent: true, hand }, right: { wrist: to, bent: true, hand } }, 500);
    expect(r.state()).toMatchObject({ knots: [], element: null });
    from = to;
  }
});

test('reset forgets everything', () => {
  const r = run().hold(L('needle', loom('right', 'wave')));
  r.weave.reset();
  expect(r.hold(REST, 60).state()).toEqual(NO_WEAVE);
});
