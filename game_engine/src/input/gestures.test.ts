import { expect, test } from 'vitest';
import type { PoseMessage } from '../config/contracts';
import { createGestures, handsNeeded, LOSS_MS, type Frame, type Point, type Side } from './gestures';

// Synthetic people in contract axes and shoulder widths, as in vision_server/tests/synth.py.
interface Limb { wrist: Point; bent?: boolean; open?: boolean; facing?: boolean }
type Person = Record<Side, Limb>;
const REST: Person = { left: { wrist: [-0.65, -1.5, 0] }, right: { wrist: [0.65, -1.5, 0] } };
const DRAW: Person = { left: { wrist: [-0.6, 0.1, -1.55] }, right: { wrist: [0.15, 0.5, -0.15], bent: true } };
const LOOSE: Person = { ...DRAW, right: { ...DRAW.right, open: true } };
const BEAM: Person = { ...REST, right: { wrist: [0.55, 0, -1.55], open: true, facing: true } };
const BARRIER: Person = {
  left: { wrist: [-0.45, -0.25, -0.75], bent: true, open: true, facing: true },
  right: { wrist: [0.45, -0.25, -0.75], bent: true, open: true, facing: true },
};
const RAISED: Person = { left: { wrist: [-0.6, 1.4, -0.2] }, right: { wrist: [0.6, 1.4, -0.2] } };
const SLAMMED: Person = { left: { wrist: [-0.5, -0.9, -0.5] }, right: { wrist: [0.5, -0.9, -0.5] } };
const mirror = ({ left, right }: Person): Person => {
  const flip = (limb: Limb): Limb => ({ ...limb, wrist: [-limb.wrist[0], limb.wrist[1], limb.wrist[2]] });
  return { left: flip(right), right: flip(left) };
};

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
    const { wrist, bent, open, facing } = person[side];
    put(shoulder, [x, 0, 0]);
    put(shoulder + 2, [(x + wrist[0]) / 2 + (bent ? Math.sign(x) * 0.6 : 0), wrist[1] / 2, wrist[2] / 2]);
    put(shoulder + 4, wrist);
    const points: Point[] = Array.from({ length: 21 }, () => [0, 0, 0]);
    [0.03, 0.01, -0.01, -0.03].forEach((across, finger) => {
      const knuckle: Point = facing ? [across * Math.sign(x), -0.09, 0] : [0, -0.09, across];
      const reach = open ? 1.9 : 0.95;
      points[5 + finger * 4] = knuckle;
      points[8 + finger * 4] = [knuckle[0] * reach, knuckle[1] * reach, knuckle[2] * reach];
    });
    hands.push({ image: points.map(() => image[shoulder + 4]), points });
  }
  return { t, pose, image, hands };
}

function run(ms = 33) {
  const step = createGestures();
  const messages: PoseMessage[] = [];
  let t = 0;
  let person = REST;
  const feed = (f: (t: number) => Frame) => void messages.push(step(f((t += ms))));
  const self = {
    messages,
    hold(next: Person, frames = 15) {
      person = next;
      for (let i = 0; i < frames; i++) feed((now) => frame(next, now));
      return self;
    },
    move(next: Person, frames = 8) {
      const from = person;
      for (let i = 1; i <= frames; i++) {
        const limb = (side: Side): Limb => ({
          ...(i * 2 >= frames ? next : from)[side],
          wrist: from[side].wrist.map((v, k) => v + ((next[side].wrist[k] - v) * i) / frames) as unknown as Point,
        });
        self.hold({ left: limb('left'), right: limb('right') }, 1);
      }
      person = next;
      return self;
    },
    empty(frames: number) {
      for (let i = 0; i < frames; i++) feed((now) => ({ t: now, pose: null, image: null, hands: [] }));
      return self;
    },
    casts: () => messages.filter((m) => m.cast_trigger).map((m) => m.spell_pose),
    last: () => messages.at(-1)!,
  };
  return self;
}

test.each([['left', (p: Person) => p], ['right', mirror]] as const)('the bow in the %s hand', (_, hand) => {
  const r = run().hold(REST).move(hand(DRAW)).hold(hand(DRAW), 20);
  expect(r.last()).toMatchObject({ spell_pose: 'BOW_DRAWING' });
  expect(r.last().charge).toBeGreaterThan(0.6);
  expect(r.last().aim_dir[2]).toBeLessThan(-0.9);
  expect(r.hold(hand(LOOSE), 30).casts()).toEqual(['BOW_RELEASE']);
});

test('lowering the bow casts nothing', () => {
  for (const frames of [4, 8, 20, 45]) {
    expect(run().hold(REST).move(DRAW).hold(DRAW, 20).move(REST, frames).hold(REST, 30).casts()).toEqual([]);
  }
});

test.each([['ZOLTRAAK_BEAM', BEAM], ['ZOLTRAAK_BEAM', mirror(BEAM)], ['BARRIER_SHIELD', BARRIER]] as const)(
  '%s casts once while held', (pose, person) => {
    const r = run().hold(REST).move(person).hold(person, 90);
    expect(r.casts()).toEqual([pose]);
    expect(r.last().spell_pose).toBe(pose);
    expect(r.move(REST).hold(REST).last().spell_pose).toBe('IDLE');
  },
);

test('a slam casts and a slow lowering does not', () => {
  expect(run().hold(REST).move(RAISED).hold(RAISED).move(SLAMMED, 6).hold(SLAMMED, 30).casts()).toEqual(['EARTH_SHATTER']);
  expect(run().hold(REST).move(RAISED, 20).hold(RAISED).move(REST, 45).hold(REST).casts()).toEqual([]);
});

test('every gesture still works at 7 camera frames a second', () => {
  const r = run(140).hold(REST, 4).move(BEAM, 2).hold(BEAM, 5).move(REST, 2).hold(REST, 4);
  r.move(BARRIER, 2).hold(BARRIER, 5).move(REST, 2).hold(REST, 4);
  r.move(DRAW, 2).hold(DRAW, 8).hold(LOOSE, 4).hold(REST, 5);
  r.move(RAISED, 2).hold(RAISED, 5).move(SLAMMED, 2).hold(SLAMMED, 4);
  expect(r.casts()).toEqual(['ZOLTRAAK_BEAM', 'BARRIER_SHIELD', 'BOW_RELEASE', 'EARTH_SHATTER']);
});

test('hands are read only while an arm is up', () => {
  expect(handsNeeded(frame(REST, 0).pose)).toBe(false);
  expect(handsNeeded(null)).toBe(false);
  for (const person of [DRAW, BEAM, mirror(BEAM), BARRIER]) expect(handsNeeded(frame(person, 0).pose)).toBe(true);
});

test('one reading of a hand never casts, however often it is repeated', () => {
  const casts = (everyNth: number) => {
    const step = createGestures();
    return Array.from({ length: 40 }, (_, i) => step({ ...frame(BEAM, i * 33), repeated: i % everyNth !== 0 }))
      .filter((m) => m.cast_trigger).length;
  };
  expect(casts(40)).toBe(0);
  expect(casts(3)).toBe(1);
});

test('losing the player ends the pose only after the grace frames', () => {
  const r = run().hold(BARRIER).empty(LOSS_MS / 33 - 1);
  expect(r.last()).toMatchObject({ tracking: true, spell_pose: 'BARRIER_SHIELD' });
  expect(r.empty(1).last()).toMatchObject({ tracking: false, spell_pose: 'IDLE', hand_pos: { left: null, right: null } });
});

test('unusable landmarks never track or give non-finite numbers', () => {
  const nan = frame(BEAM, 33);
  const broken = { ...nan, pose: nan.pose!.map(() => [NaN, NaN, NaN, 1] as const) };
  expect(createGestures()(broken)).toMatchObject({ tracking: false, spell_pose: 'IDLE', aim_dir: [0, 0, -1] });
});
