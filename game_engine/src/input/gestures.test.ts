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

function run(ms = 33, make: (person: Person, t: number) => Frame = frame) {
  const step = createGestures();
  const messages: PoseMessage[] = [];
  let t = 0;
  let person = REST;
  const feed = (f: (t: number) => Frame) => void messages.push(step(f((t += ms))));
  const self = {
    messages,
    hold(next: Person, frames = 15) {
      person = next;
      for (let i = 0; i < frames; i++) feed((now) => make(next, now));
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

// The releases of docs/MAGIC.md. Here arms have a fixed length, so elbows bend as a hand passes near its shoulder.
const at = (x: number, y: number, z: number, hand: Omit<Limb, 'wrist'> = {}): Limb => ({ wrist: [x, y, z], ...hand });
const PALM = { open: true, facing: true };
const both = (x: number, y: number, z: number, hand = {}): Person => ({ left: at(-x, y, z, hand), right: at(x, y, z, hand) });
// Where people in photos hold a hand sign, by the model's reading.
const LOOM = both(0.79, 0.15, -0.84);
const LEAVES = both(0.79, 0.15, -0.84, PALM);
const PALMS = both(0.28, -0.25, -0.75, PALM);
const FIST = at(0.5, 0.05, -1.55);
const COCKED = at(0.75, 1.05, 0.05);
const THROWN = at(0.45, 0.15, -1.5, { open: true, facing: true });
const UP = at(0.55, 1.55, -0.1);
const CROSSED = both(-0.3, -0.25, -0.4);
const WIDE = both(1.95, 0.05, -0.25);
const PLANTED = both(0.13, -0.95, -0.75);
const TYPING = both(0.32, -0.95, -0.85);

/** Reproducible, about 0 to 1. */
function random(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Arms of a fixed length, noise on every landmark, and hands read only when the feed would. */
function human(noise: number, seed = 1, hidden: (person: Person) => boolean = () => false) {
  const next = random(seed);
  const jitter = () => noise * 0.38 * Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
  return (person: Person, t: number): Frame => {
    const made = frame(person, t);
    const pose = made.pose!.map(([x, y, z, seen]) => [x, y, z, seen] as [number, number, number, number]);
    for (const [shoulder, out] of [[11, 1], [12, -1]] as const) {
      const [from, to] = [pose[shoulder], pose[shoulder + 4]];
      const [upper, lower] = [0.85 * 0.38, 0.8 * 0.38];
      const line = [0, 1, 2].map((k) => to[k] - from[k]);
      const length = Math.hypot(...line);
      const along = Math.min((length ** 2 + upper ** 2 - lower ** 2) / (2 * length), upper);
      // The elbow hangs down and a little outward.
      const hang = [0.4 * out, 1, 0.3];
      const dot = hang.reduce((sum, v, k) => sum + v * line[k], 0) / length ** 2;
      const aside = hang.map((v, k) => v - dot * line[k]);
      const off = Math.sqrt(upper ** 2 - along ** 2) / Math.hypot(...aside);
      for (let k = 0; k < 3; k++) pose[shoulder + 2][k] = from[k] + (line[k] / length) * along + aside[k] * off;
    }
    for (const p of pose) if (p[3] > 0) for (let k = 0; k < 3; k++) p[k] += jitter();
    const [left, right] = made.hands;
    return { ...made, pose, hands: !handsNeeded(pose) ? [] : hidden(person) ? [left] : [left, right] };
  };
}

type Step = readonly [Person, move: number, hold: number]; // times in ms
function play(steps: readonly Step[], { fps = 30, pace = 1, noise = 0.05, seed = 1, from = REST, hidden }: {
  fps?: number; pace?: number; noise?: number; seed?: number; from?: Person; hidden?: (person: Person) => boolean;
} = {}) {
  const ms = 1000 / fps;
  const r = run(ms, human(noise, seed, hidden)).hold(from, Math.ceil(700 / ms));
  for (const [person, move, hold] of steps) {
    r.move(person, Math.max(1, Math.round((move * pace) / ms))).hold(person, Math.ceil(hold / ms));
  }
  return r;
}

const left = LOOM.left;
const low = REST.left;
const down: Step = [REST, 500, 900];
const RELEASES: Record<string, readonly Step[]> = {
  LANCE_THRUST: [[{ left: low, right: LOOM.right }, 400, 300], [{ left: low, right: FIST }, 220, 500]],
  ORB_THROW: [[{ left: low, right: COCKED }, 450, 250], [{ left: low, right: THROWN }, 240, 450]],
  RAIN_CALL: [[{ left: low, right: UP }, 450, 700]],
  NOVA_BURST: [[CROSSED, 400, 350], [WIDE, 260, 500]],
  MINE_PLANT: [[LOOM, 400, 300], [PLANTED, 300, 650]],
  ZOLTRAAK_BEAM: [[{ left: low, right: BEAM.right }, 350, 500]],
  BARRIER_SHIELD: [[PALMS, 350, 600]],
  EARTH_SHATTER: [[RAISED, 450, 450], [SLAMMED, 200, 500]],
  BOW_RELEASE: [[DRAW, 400, 900], [LOOSE, 33, 500]],
};
const FROM_LOOM: Record<string, readonly Step[]> = {
  LANCE_THRUST: [[LOOM, 400, 400], [{ left, right: FIST }, 220, 500]],
  ORB_THROW: [[LOOM, 400, 400], [{ left, right: COCKED }, 300, 200], [{ left, right: THROWN }, 240, 450]],
  RAIN_CALL: [[LOOM, 400, 400], [{ left, right: UP }, 350, 700]],
  NOVA_BURST: [[LEAVES, 400, 400], ...RELEASES.NOVA_BURST],
  MINE_PLANT: [[LEAVES, 400, 400], [PLANTED, 300, 650]],
  ZOLTRAAK_BEAM: [[LEAVES, 400, 400], [{ left: LEAVES.left, right: BEAM.right }, 250, 500]],
  BARRIER_SHIELD: [[LEAVES, 400, 400], [PALMS, 250, 600]],
  EARTH_SHATTER: [[LOOM, 400, 400], ...RELEASES.EARTH_SHATTER],
  BOW_RELEASE: [[LOOM, 400, 400], ...RELEASES.BOW_RELEASE],
};
const head = at(0.35, 1.05, -0.15);
const mouth = at(0.2, 0.3, -0.5);
const ORDINARY: Record<string, readonly Step[]> = {
  rest: [[REST, 33, 2000]],
  waving: [0, 1, 2, 3].map((i) => [{ left: low, right: at(i % 2 ? 0.6 : 1.15, 0.75, -0.4, PALM) }, 250, 60]),
  'crossed arms': [[both(-0.35, -0.55, -0.4), 500, 2500]],
  'hands in the lap': [[both(0.12, -1.4, -0.65), 500, 2500]],
  'hands joined on the desk': [[TYPING, 500, 800], [both(0.12, -0.95, -0.8), 350, 2000]],
  stretching: [[both(0.3, 1.5, 0), 900, 1200], [both(1.3, 0.4, 0), 1000, 100]],
  'scratching the head': [[{ left: low, right: head }, 450, 300],
    ...[0, 1, 2].map((i): Step => [{ left: low, right: at(0.35 + (i % 2) * 0.12, 1.05, -0.1) }, 120, 60]), [TYPING, 500, 600]],
  typing: [0, 1, 2, 3].map((i) => [{ left: at(-0.3 - (i % 2) * 0.1, -0.95, -0.85), right: at(0.4 - (i % 2) * 0.1, -0.92, -0.9) }, 150, 250]),
  drinking: [[{ left: low, right: at(0.5, -0.8, -1.1) }, 500, 200], [{ left: low, right: mouth }, 600, 1200],
    [{ left: low, right: at(0.5, -0.8, -1.1) }, 600, 300]],
  'drinking with both hands': [[both(0.13, -0.95, -0.8), 500, 300], [both(0.13, 0.2, -0.5), 600, 1200], [both(0.13, -0.95, -0.8), 500, 900]],
  'reaching slowly with a fist': [[{ left: low, right: LOOM.right }, 500, 300], [{ left: low, right: FIST }, 1600, 800]],
};

const SETTINGS = [30, 15, 7].flatMap((fps) => [0.8, 1, 1.3].flatMap((pace) => [1, 2, 3, 4].map((seed) => ({ fps, pace, seed }))));

test.each(Object.keys(RELEASES))('%s casts only itself, once, at any pace, frame rate and start', (pose) => {
  for (const setting of SETTINGS) {
    for (const steps of [RELEASES[pose], FROM_LOOM[pose]]) {
      expect({ setting, casts: play([...steps, down], setting).casts() }).toEqual({ setting, casts: [pose] });
    }
  }
});

test.each(['LANCE_THRUST', 'ORB_THROW', 'RAIN_CALL', 'NOVA_BURST', 'MINE_PLANT'])('%s works at 5 camera frames a second', (pose) => {
  for (let seed = 1; seed <= 8; seed++) {
    for (const steps of [RELEASES[pose], FROM_LOOM[pose]]) expect(play([...steps, down], { fps: 5, seed }).casts()).toEqual([pose]);
  }
});

test.each(Object.keys(ORDINARY))('%s casts nothing', (name) => {
  for (const setting of SETTINGS) {
    expect({ setting, casts: play([...ORDINARY[name], down], setting).casts() }).toEqual({ setting, casts: [] });
  }
});

test.each([30, 7])('two minutes of ordinary movement at %i frames a second cast nothing', (fps) => {
  for (let seed = 1; seed <= 5; seed++) {
    const next = random(seed * 1000);
    const steps: Step[] = [];
    for (let ms = 0; ms < 120_000;) {
      const names = Object.keys(ORDINARY);
      const pace = 0.8 + next() * 0.8;
      for (const [person, move, hold] of ORDINARY[names[Math.floor(next() * names.length)]]) {
        steps.push([person, move * pace, hold * pace]);
        ms += (move + hold) * pace;
      }
    }
    expect({ seed, casts: play(steps, { fps, seed }).casts() }).toEqual({ seed, casts: [] });
  }
});

test.each([30, 7])('any two releases in succession at %i frames a second', (fps) => {
  for (const first of Object.keys(RELEASES)) {
    for (const second of Object.keys(RELEASES)) {
      const steps = [...FROM_LOOM[first], [LOOM, 400, 400] as Step, ...FROM_LOOM[second].slice(1), down];
      expect(play(steps, { fps }).casts()).toEqual([first, second]);
    }
  }
});

test('a bow in either hand never fires a lance', () => {
  const nocked: Person = { left: at(-0.4, 0.1, -1.5), right: at(-0.1, 0.1, -1.3) };
  for (const hand of [(p: Person) => p, mirror]) {
    for (const setting of SETTINGS) {
      expect(play([[hand(DRAW), 350, 900], [hand(LOOSE), 33, 500], down], setting).casts()).toEqual(['BOW_RELEASE']);
      expect(play([[hand(nocked), 300, 300], [hand(DRAW), 400, 900], [REST, 600, 600]], setting).casts()).toEqual([]);
    }
  }
});

test('a straight arm that swings up with a fist is no lance', () => {
  const swing = [-0.9, -0.5, 0].map((angle): Step => [
    { left: low, right: at(0.55, 1.55 * Math.sin(angle), -1.55 * Math.cos(angle)) }, 90, 0]);
  expect(play([...swing, [{ left: low, right: FIST }, 33, 800], down]).casts()).toEqual([]);
});

test('what the hand does after a lance, a beam or an orb casts nothing more', () => {
  const [fist, palm] = [FIST, { ...FIST, ...PALM }].map((right): Person => ({ left: low, right }));
  expect(play([...RELEASES.LANCE_THRUST, [palm, 33, 900], [fist, 33, 900], down]).casts()).toEqual(['LANCE_THRUST']);
  expect(play([RELEASES.LANCE_THRUST[0], [palm, 220, 500], [fist, 33, 900], down]).casts()).toEqual(['ZOLTRAAK_BEAM']);
  expect(play([...RELEASES.ORB_THROW, [palm, 33, 900], [fist, 33, 900], down]).casts()).toEqual(['ORB_THROW']);
});

test('a hand that is not found while it points at the camera', () => {
  const hidden = ({ right }: Person) => right.wrist[2] < -0.9;
  for (const fps of [30, 7]) {
    const cast = (steps: readonly Step[], unseen = hidden) => play([...steps, down], { fps, hidden: unseen }).casts();
    expect(cast(FROM_LOOM.LANCE_THRUST)).toEqual(['LANCE_THRUST']); // it was a fist on the way
    expect(cast(FROM_LOOM.ORB_THROW)).toEqual(['ORB_THROW']);
    expect(cast(FROM_LOOM.ZOLTRAAK_BEAM)).toEqual([]);
    expect(cast(FROM_LOOM.LANCE_THRUST, () => true)).toEqual([]); // never seen
  }
});

test('one reading of a fist is no lance, however often it is repeated', () => {
  const casts = (everyNth: number) => {
    const make = human(0);
    let i = 0;
    const r = run(33, (person, t) => ({ ...make(person, t), repeated: i++ % everyNth !== 0 }));
    r.hold(LOOM, 12).move({ left, right: FIST }, 7).hold({ left, right: FIST }, 20);
    return r.casts();
  };
  expect(casts(100)).toEqual([]);
  expect(casts(3)).toEqual(['LANCE_THRUST']);
});

test('a rain or a mine lasts while held, and a lance aims along the arm', () => {
  expect(play(RELEASES.RAIN_CALL).last().spell_pose).toBe('RAIN_CALL');
  expect(play(RELEASES.MINE_PLANT).last().spell_pose).toBe('MINE_PLANT');
  const aside = play([RELEASES.LANCE_THRUST[0], [{ left: low, right: at(1.1, 0.3, -1.4) }, 220, 500]]);
  const aim = aside.messages.find((m) => m.cast_trigger)!.aim_dir;
  expect(aim[0]).toBeGreaterThan(0.2);
  expect(aim[2]).toBeLessThan(-0.8);
});

test('hands that are read late and seldom do not turn one release into another', () => {
  // The body at 30 frames a second, the hands at 10, each reading 100 ms old.
  const late = (seed: number) => {
    const make = human(0.05, seed);
    const past: Frame[] = [];
    let hands: Frame['hands'] = [];
    let i = 0;
    return (person: Person, t: number): Frame => {
      const now = make(person, t);
      past.push(now);
      const fresh = i++ % 3 === 0;
      if (fresh) hands = past.at(-4)?.hands ?? [];
      return { ...now, hands: handsNeeded(now.pose) ? hands : [], repeated: !fresh };
    };
  };
  for (let seed = 1; seed <= 10; seed++) {
    const casts = (weaving: Person, end: Limb) => run(33, late(seed)).hold(REST).move(weaving, 12).hold(weaving, 12)
      .move({ left: weaving.left, right: end }, 7).hold({ left: weaving.left, right: end }, 18).move(REST, 15).hold(REST, 20).casts();
    expect(casts(LOOM, BEAM.right)).toEqual(['ZOLTRAAK_BEAM']); // from a Stone
    expect(casts(LEAVES, FIST)).toEqual(['LANCE_THRUST']); // from a Leaf
    expect(casts(LEAVES, BEAM.right)).toEqual(['ZOLTRAAK_BEAM']);
    expect(casts(LOOM, FIST)).toEqual(['LANCE_THRUST']);
  }
});

test('open hands beside the shoulders are roots, never a barrier, and straight arms ahead are one', () => {
  const ahead = both(0.5, -0.05, -1.5, PALM);
  for (const setting of SETTINGS) {
    expect(play([[LEAVES, 400, 1500], down], setting).casts()).toEqual([]);
    expect(play([[ahead, 350, 600], down], setting).casts()).toEqual(['BARRIER_SHIELD']);
  }
});

test('a beam from the left hand may leave the right one in the loom', () => {
  for (const setting of SETTINGS) {
    expect(play([...FROM_LOOM.ZOLTRAAK_BEAM.map(([p, move, hold]): Step => [mirror(p), move, hold]), down], setting).casts())
      .toEqual(['ZOLTRAAK_BEAM']);
  }
});

test('from the loom, a bow held in the right hand is still a bow', () => {
  for (const setting of SETTINGS) {
    expect(play([[LOOM, 400, 400], [mirror(DRAW), 400, 900], [mirror(LOOSE), 33, 500], down], setting).casts()).toEqual(['BOW_RELEASE']);
  }
});
