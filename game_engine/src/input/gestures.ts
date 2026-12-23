// Landmarks in, contract messages out. Began as a copy of vision_server/aether_vision/gestures.py and config.py, and the
// bow, barrier, slam and beam still use its numbers. Only this file knows the loom and the lance, orb, rain, nova and
// mine (docs/MAGIC.md), and it lets a beam or a barrier tell a hand in the loom from one that is in use.
// The server counts frames at 30 a second; this counts time, because a page may see far fewer.
// Lengths are in shoulder widths from the shoulder midpoint, in the axes of docs/WS_CONTRACT.md.
import type { PoseMessage, SpellPose } from '../config/contracts';

export type Point = readonly [number, number, number];
type Flat = readonly [number, number];
export type Side = 'left' | 'right';

/** What the body model found. Image points are in units of image height, not mirrored. */
export interface Body {
  /** 33 world landmarks and their visibility. */
  pose: readonly (readonly [number, number, number, number])[] | null;
  image: readonly Flat[] | null;
}
/** What the hand model found: 21 landmarks of each hand, from the wrist to the fingertips, in the image and in metres. */
export type Hands = readonly { image: readonly Flat[]; points: readonly Point[] }[];

/** One camera frame of MediaPipe landmarks. */
export interface Frame extends Body {
  t: number;
  hands: Hands;
  /** The hands are those of the frame before, because the hand model has not finished a newer one. */
  repeated?: boolean;
}

const HOLD_MS = 99; // a pose must match this long to start, in at least two frames
export const LOSS_MS = 198; // and be missing this long to end, in at least two frames
const STILL_MS = 250; // for a pose that ordinary movements pass through
const QUICK_MS = 60; // the end of a fast movement: the movement before it is evidence too
const COOLDOWN_MS = 300;
const MIN_VISIBILITY = 0.5;
const MIN_SHOULDER_M = 0.1;
const HAND_MATCH = 0.7;
const MIN_CUTOFF = 1.5;
const BETA = 0.5;
const D_CUTOFF = 1;
const OPEN_HAND = 1.5;
const CLOSED_HAND = 1.3;
const PALM_FORWARD = 0.4;
const STRAIGHT_ARM = 0.82;
const RAISED_ARM = -0.45;
const BOW_FACE_DIST = 1;
const CHARGE_MIN_SEP = 0.9;
const CHARGE_MAX_SEP = 1.8;
const SNAP_DIST = 0.35;
const SNAP_WINDOW_MS = 297;
const SNAP_MAX_DROP = 0.3;
const SNAP_STILL = 0.1;
const BEAM_FORWARD = 0.7;
const BEAM_OTHER_LOW = -0.5;
const BARRIER_MIN_Y = -0.9;
const BARRIER_MAX_Y = 0.35;
const BARRIER_FORWARD = 0.35;
const BARRIER_MAX_SEP = 2.2;
const BARRIER_REACH = 1; // of straight arms
const BARRIER_EVEN = 0.8; // one palm far ahead of the other is a beam
const SHATTER_RAISE = 0.45;
const SHATTER_LOW = -0.3;
const SHATTER_WINDOW_MS = 400;
// The loom: a hand beside its own shoulder, elbow bent, from the chest (BEAM_OTHER_LOW) up to the nose.
// 530 photos of people showing a hand sign gave 0.5 to 1.07 aside and 0.56 to 1.1 forward for nine in ten.
const LOOM_MIN_SIDE = 0.5; // the palms of a barrier are closer together, or the arms straight
const LOOM_MAX_SIDE = 1.15; // arms held out to the sides are further
const LOOM_MAX_FORWARD = 1.25;
const LOOM_ABOVE_NOSE = 0.05;
const REACH_MIN_Y = -0.35; // direction of the arm: higher than reaching for something on the desk
const PUNCH_BENT = 0.78; // a straight arm that swings up is not a punch
const PUNCH_TRAVEL = 0.45; // the loom is already about 0.85 forward
const PUNCH_WINDOW_MS = 450;
const FIST_READINGS = 2;
const FIST_MEMORY_MS = 650; // a fist that points at the camera is often not found
const ORB_ABOVE_NOSE = 0.1; // above the loom
const ORB_WINDOW_MS = 520;
const RAIN_UP = 0.85;
const RAIN_ABOVE_NOSE = 0.5;
const ELBOW_UP = 0.3;
const NOVA_CROSSED = 0.2;
const NOVA_MIN_Y = -0.8;
const NOVA_WIDE = 1.2; // of each hand from the middle; hanging hands are at about 0.65
const NOVA_WINDOW_MS = 450;
const MINE_TOGETHER = 0.45; // typing hands are little further apart
const MINE_LEAVE = 0.6; // once together
const MINE_MIN_Y = -1.25; // the lap is lower
const MINE_MAX_Y = -0.6;
const MINE_FORWARD = 0.3;
// Hands also rest joined on a desk or hold a cup there, so a mine starts with both in the loom, still for a moment.
const MINE_STILL = 0.35;
const MINE_STILL_MS = 190;
const MINE_WINDOW_MS = 900;

const NOSE = 0;
const SIDES = ['left', 'right'] as const;
const OTHER = { left: 'right', right: 'left' } as const;
const ARMS = { left: [11, 13, 15], right: [12, 14, 16] } as const; // shoulder, elbow, wrist
const BODY = [NOSE, 11, 12, 13, 14, 15, 16];
const FORWARD: Point = [0, 0, -1];

const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((v, i) => v - b[i]));
const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (v: Point): Point | null => {
  const n = Math.hypot(...v);
  return n > 1e-9 ? [v[0] / n, v[1] / n, v[2] / n] : null;
};
const sane = (point: readonly number[]) => point.every((c) => Math.abs(c) < 100); // false for NaN too

/** One Euro filter (Casiez et al. 2012). */
function oneEuro() {
  let x: number[] | null = null;
  let dx = [0, 0, 0];
  let last = 0;
  const alpha = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
  return (point: Point, t: number): Point => {
    if (!x) {
      x = [...point];
    } else {
      const dt = Math.max(t - last, 1) / 1000;
      const from = x;
      dx = dx.map((d, i) => d + alpha(D_CUTOFF, dt) * ((point[i] - from[i]) / dt - d));
      x = from.map((v, i) => v + alpha(MIN_CUTOFF + BETA * Math.abs(dx[i]), dt) * (point[i] - v));
    }
    last = t;
    return [x[0], x[1], x[2]];
  };
}

interface Arm { wrist: Point; direction: Point; straight: number }
/** `forward`: how much the palm faces the camera, up to 1. */
interface HandShape { openness: number; forward: number }
type Sided<T> = Partial<Record<Side, T>>;

function handShape(points: readonly Point[], side: Side): HandShape | null {
  const reach = (ids: number[]) => ids.reduce((sum, i) => sum + dist(points[0], points[i]), 0);
  const knuckles = reach([5, 9, 13, 17]);
  const a = sub(points[5], points[0]);
  const b = sub(points[17], points[0]);
  const normal = unit([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]);
  if (knuckles < 1e-6 || !normal) return null;
  // MediaPipe z points away from the camera, and the two hands are mirror images.
  return { openness: reach([8, 12, 16, 20]) / knuckles, forward: side === 'right' ? -normal[2] : normal[2] };
}

/** Gives each detected hand to the nearest wrist of the body in the image. Ignores MediaPipe's handedness. */
export function assignHands({ hands, image }: Pick<Frame, 'hands' | 'image'>): Sided<Hands[number]> {
  const found: Sided<Hands[number]> = {};
  if (!image) return found;
  const limit = Math.max(HAND_MATCH * dist(image[11], image[12]), 0.1);
  const used = new Set<unknown>();
  const pairs = hands
    .flatMap((hand) => SIDES.map((side) => ({ hand, side, distance: dist(hand.image[0], image[ARMS[side][2]]) })))
    .sort((a, b) => a.distance - b.distance);
  for (const { hand, side, distance } of pairs) {
    if (!(distance <= limit) || used.has(hand) || found[side]) continue;
    if (hand.points.length !== 21 || !hand.points.every(sane)) continue;
    found[side] = hand;
    used.add(hand);
  }
  return found;
}

function matchHands(frame: Frame): Sided<HandShape> {
  const { left, right } = assignHands(frame);
  return {
    left: (left && handShape(left.points, 'left')) ?? undefined,
    right: (right && handShape(right.points, 'right')) ?? undefined,
  };
}

const GESTURES = [
  'BOW_DRAWING', 'BOW_RELEASE', 'ZOLTRAAK_BEAM', 'BARRIER_SHIELD', 'EARTH_SHATTER',
  'LANCE_THRUST', 'ORB_THROW', 'RAIN_CALL', 'NOVA_BURST', 'MINE_PLANT',
] as const;
type Gesture = (typeof GESTURES)[number];
/** These depend on the shape of a hand, so a repeated reading is no further evidence for them. */
const BY_HAND: readonly Gesture[] = ['BOW_RELEASE', 'ZOLTRAAK_BEAM', 'BARRIER_SHIELD', 'LANCE_THRUST'];
/** A moment, not something to hold: the pose just times out. */
const MOMENTS: readonly SpellPose[] = ['BOW_RELEASE', 'LANCE_THRUST', 'ORB_THROW', 'NOVA_BURST'];
const HOLDS: Partial<Record<Gesture, number>> = {
  LANCE_THRUST: QUICK_MS, ORB_THROW: QUICK_MS, NOVA_BURST: QUICK_MS, RAIN_CALL: STILL_MS, MINE_PLANT: STILL_MS,
};
/** Every start from IDLE, the most specific first. */
const STARTS = [
  'ORB_THROW', 'LANCE_THRUST', 'NOVA_BURST', 'BOW_DRAWING', 'BARRIER_SHIELD', 'ZOLTRAAK_BEAM', 'RAIN_CALL', 'MINE_PLANT',
] as const;
type Joints = Partial<Record<number, Point>>;

/** Whether a wrist is high enough for a gesture that needs the hand's shape. Hanging arms save that work. */
export function handsNeeded(pose: Frame['pose']): boolean {
  if (!pose) return false;
  const width = dist(pose[11].slice(0, 3), pose[12].slice(0, 3));
  const shoulders = (pose[11][1] + pose[12][1]) / 2;
  return [15, 16].some((i) => (shoulders - pose[i][1]) / width > BARRIER_MIN_Y - 0.2);
}

export function createGestures() {
  let lastCast = -1e9;
  let seq = 0;
  const reset = () => ({
    tracking: false,
    badFrames: 0,
    seenAt: 0,
    pose: 'IDLE' as SpellPose,
    lost: 0,
    heldAt: 0,
    counts: Object.fromEntries(GESTURES.map((g) => [g, 0])) as Record<Gesture, number>, // frames matched in a row
    since: Object.fromEntries(GESTURES.map((g) => [g, 0])) as Record<Gesture, number>,
    charge: 0,
    aim: FORWARD,
    bowSide: 'left' as Side,
    seenClosed: false,
    draws: [] as { t: number; away: number; height: number }[],
    bowSpent: false, // released, and the draw stance has not been broken since
    beamLocked: false,
    raisedFrames: 0,
    raisedSince: 0,
    raisedAt: -Infinity,
    // How the right arm came to point ahead, until it relaxes. 'spent' after its cast.
    reach: null as 'throw' | 'punch' | 'other' | 'beam' | 'spent' | null,
    reachAim: FORWARD,
    relaxedSince: null as number | null,
    path: [] as { t: number; z: number }[], // of the right wrist
    bentAt: -Infinity,
    cockedAt: -Infinity,
    fists: 0, // readings in a row of a closed right hand
    fistAt: -Infinity,
    crossedAt: -Infinity,
    woven: [] as { t: number; at: number[] }[], // both hands in the loom, near where they are now
    stillAt: -Infinity,
    filters: new Map(BODY.map((i) => [i, oneEuro()])),
  });
  let s = reset();

  /** Filtered points, or null if the shoulders are unusable. */
  function readBody({ pose, t }: Frame): Joints | null {
    if (!pose || pose.length < 33) return null;
    const at = (i: number): Point => [pose[i][0], pose[i][1], pose[i][2]];
    const visible = (i: number) => pose[i][3] >= MIN_VISIBILITY && sane(at(i));
    if (!visible(11) || !visible(12)) return null;
    const [left, right] = [at(11), at(12)];
    const width = dist(left, right);
    if (width < MIN_SHOULDER_M) return null;
    const body: Joints = {};
    for (const i of BODY) {
      if (!visible(i)) {
        s.filters.set(i, oneEuro());
        continue;
      }
      const [x, y, z] = at(i).map((c, k) => (c - (left[k] + right[k]) / 2) / width);
      // MediaPipe has x to the image's right and y down. This also un-mirrors.
      body[i] = s.filters.get(i)!([-x, -y, z], t);
    }
    return body;
  }

  const inLoom = (side: Side, arm?: Arm, nose?: Point) => {
    if (!arm || arm.straight > STRAIGHT_ARM) return false;
    const [x, y, z] = arm.wrist;
    const aside = side === 'right' ? x : -x;
    return aside > LOOM_MIN_SIDE && aside < LOOM_MAX_SIDE && z > -LOOM_MAX_FORWARD
      && y >= BEAM_OTHER_LOW && y < (nose?.[1] ?? 0.7) + LOOM_ABOVE_NOSE;
  };

  /** `loom`: which hands are in the loom. */
  function bow(t: number, arms: Sided<Arm>, extended: Sided<boolean>, hands: Sided<HandShape>, open: Sided<boolean>, loom: Sided<boolean>, nose?: Point) {
    let drawing = false;
    let release = false;
    if (!nose) return { drawing, release };
    for (const side of s.pose === 'BOW_DRAWING' ? [s.bowSide] : SIDES) {
      const holding = arms[side];
      const draw = arms[OTHER[side]];
      if (!holding || !draw || !extended[side]) continue;
      // The loom is near the face too. A right arm ahead of it is a lance or a beam, and so is a left palm.
      if (s.pose !== 'BOW_DRAWING' && loom[OTHER[side]] && (side === 'right' || open[side])) continue;
      const face = dist(draw.wrist, nose) < BOW_FACE_DIST;
      drawing = face && draw.straight < STRAIGHT_ARM;
      let movedBack = 0;
      if (s.pose === 'BOW_DRAWING') {
        const shape = hands[OTHER[side]];
        if (shape && shape.openness < CLOSED_HAND) s.seenClosed = true;
        const opened = face && s.seenClosed && shape !== undefined && shape.openness > OPEN_HAND;
        // Horizontal distance only, so lowering the hand is not a snap.
        const away = Math.hypot(draw.wrist[0] - nose[0], draw.wrist[2] - nose[2]);
        s.draws.push({ t, away, height: draw.wrist[1] });
        s.draws = s.draws.filter((d) => t - d.t <= SNAP_WINDOW_MS);
        movedBack = away - Math.min(...s.draws.map((d) => d.away));
        const dropped = Math.max(...s.draws.map((d) => d.height)) - draw.wrist[1];
        release = (opened || movedBack > SNAP_DIST) && dropped < SNAP_MAX_DROP;
      }
      if (drawing || release) {
        s.bowSide = side;
        if (drawing && !release && movedBack < SNAP_STILL) {
          const pulled = (dist(holding.wrist, draw.wrist) - CHARGE_MIN_SEP) / (CHARGE_MAX_SEP - CHARGE_MIN_SEP);
          s.charge = Math.min(Math.max(pulled, 0), 1);
          s.aim = holding.direction;
        }
        break;
      }
    }
    if (!drawing) s.bowSpent = false;
    return { drawing: drawing && !s.bowSpent, release };
  }

  function beam(arms: Sided<Arm>, extended: Sided<boolean>, open: Sided<boolean>, loom: Sided<boolean>) {
    for (const side of SIDES) {
      const arm = arms[side];
      const other = arms[OTHER[side]];
      if (!arm || !extended[side] || s.beamLocked || !open[side]) continue;
      if (side === 'right' && (s.reach === 'throw' || s.reach === 'spent')) continue;
      if (-arm.direction[2] > BEAM_FORWARD && (!other || other.wrist[1] < BEAM_OTHER_LOW || loom[OTHER[side]])) {
        if (s.pose === 'IDLE' || s.pose === 'ZOLTRAAK_BEAM') s.aim = arm.direction;
        return true;
      }
    }
    return false;
  }

  function barrier({ left, right }: Sided<Arm>, open: Sided<boolean>) {
    if (!left || !right || !open.left || !open.right) return false;
    // An open hand beside its shoulder is a root, or on its way there or back.
    const aside = ({ straight, wrist: [x, , z] }: Arm) =>
      Math.abs(x) > LOOM_MIN_SIDE && (straight < STRAIGHT_ARM || z > -BARRIER_REACH);
    const uneven = Math.abs(left.wrist[2] - right.wrist[2]) > BARRIER_EVEN;
    if (s.pose !== 'BARRIER_SHIELD' && (aside(left) || aside(right) || uneven)) return false;
    const inFront = ({ wrist: [, y, z] }: Arm) => y > BARRIER_MIN_Y && y < BARRIER_MAX_Y && z < -BARRIER_FORWARD;
    const apart = right.wrist[0] - left.wrist[0]; // negative when crossed
    return inFront(left) && inFront(right) && apart > 0 && apart < BARRIER_MAX_SEP;
  }

  function shatter(t: number, { left, right }: Sided<Arm>, nose?: Point) {
    if (!left || !right || !nose) {
      s.raisedFrames = 0;
      return false;
    }
    const heights = [left.wrist[1], right.wrist[1]];
    if (Math.min(...heights) - nose[1] > SHATTER_RAISE) {
      if (s.raisedFrames++ === 0) s.raisedSince = t;
      if (s.raisedFrames > 1 && t - s.raisedSince >= HOLD_MS) s.raisedAt = t;
      return false;
    }
    s.raisedFrames = 0;
    const slamming = s.counts.EARTH_SHATTER > 0; // already counting: the window was met
    return Math.max(...heights) < SHATTER_LOW && (slamming || t - s.raisedAt <= SHATTER_WINDOW_MS);
  }

  /** The right arm pointing ahead: what it is depends on where it came from. */
  function reach(t: number, { left, right }: Sided<Arm>, extended: boolean, leftInLoom: boolean, nose?: Point) {
    if (!extended) s.relaxedSince ??= t;
    if (s.relaxedSince !== null && t - s.relaxedSince >= HOLD_MS) s.reach = null;
    if (extended) s.relaxedSince = null;
    if (!right || !nose) return { lance: false, orb: false };
    const { wrist: [, y, z], direction, straight } = right;
    if (straight < PUNCH_BENT) s.bentAt = t;
    if (straight < STRAIGHT_ARM && y > nose[1] + ORB_ABOVE_NOSE) s.cockedAt = t;
    s.path.push({ t, z });
    s.path = s.path.filter((p) => t - p.t <= PUNCH_WINDOW_MS);
    if (!extended || -direction[2] <= BEAM_FORWARD || direction[1] <= REACH_MIN_Y) return { lance: false, orb: false };
    s.reach ??= t - s.cockedAt <= ORB_WINDOW_MS ? 'throw' : 'other';
    const travel = Math.max(...s.path.map((p) => p.z)) - z;
    // The arm can count as straight before the punch has gone far enough.
    if (s.reach === 'other' && t - s.bentAt <= PUNCH_WINDOW_MS && travel > PUNCH_TRAVEL) s.reach = 'punch';
    s.reachAim = direction;
    const free = !s.beamLocked && (!left || left.wrist[1] < BEAM_OTHER_LOW || leftInLoom);
    const fist = s.fists >= FIST_READINGS && t - s.fistAt <= FIST_MEMORY_MS;
    return { lance: free && fist && s.reach === 'punch', orb: free && s.reach === 'throw' };
  }

  function rain({ right }: Sided<Arm>, body: Joints, nose?: Point) {
    if (!right || !nose || right.straight <= STRAIGHT_ARM || right.direction[1] <= RAIN_UP) return false;
    // The hand of a raised left arm can be above the picture, so its elbow counts too.
    const leftUp = (body[15]?.[1] ?? -Infinity) > nose[1] + LOOM_ABOVE_NOSE || (body[13]?.[1] ?? -Infinity) > ELBOW_UP;
    return right.wrist[1] > nose[1] + RAIN_ABOVE_NOSE && !leftUp;
  }

  function nova(t: number, { left, right }: Sided<Arm>) {
    if (!left || !right) return false;
    const [a, b] = [left.wrist, right.wrist];
    if (Math.min(a[1], b[1]) < NOVA_MIN_Y) return false;
    if (a[0] - b[0] > NOVA_CROSSED) s.crossedAt = t;
    const flung = s.counts.NOVA_BURST > 0 || t - s.crossedAt <= NOVA_WINDOW_MS;
    return flung && Math.min(-a[0], b[0]) > NOVA_WIDE;
  }

  function mine(t: number, { left, right }: Sided<Arm>, loom: Sided<boolean>) {
    if (!left || !right) return false;
    const [a, b] = [left.wrist, right.wrist];
    if (loom.left && loom.right) {
      const now = { t, at: [a[0], a[1], b[0], b[1]] }; // without the depth, which is the least certain
      const moved = s.woven.findLastIndex((w) => t - w.t > MINE_WINDOW_MS || dist(w.at, now.at) > MINE_STILL);
      s.woven = [...s.woven.slice(moved + 1), now];
      if (t - s.woven[0].t >= MINE_STILL_MS) s.stillAt = t;
    }
    const together = s.counts.MINE_PLANT > 0 || s.pose === 'MINE_PLANT';
    if (!together && t - s.stillAt > MINE_WINDOW_MS) return false;
    return dist(a, b) < (together ? MINE_LEAVE : MINE_TOGETHER) && Math.min(a[1], b[1]) > MINE_MIN_Y && Math.max(a[1], b[1]) < MINE_MAX_Y
      && Math.max(a[2], b[2]) < -MINE_FORWARD;
  }

  function match(t: number, body: Joints, hands: Sided<HandShape>, repeated: boolean): Record<Gesture, boolean> {
    const arms: Sided<Arm> = {};
    const extended: Sided<boolean> = {};
    const open: Sided<boolean> = {};
    const loom: Sided<boolean> = {};
    const nose = body[NOSE];
    for (const side of SIDES) {
      const [shoulder, elbow, wrist] = ARMS[side].map((i) => body[i]);
      const direction = shoulder && wrist && unit(sub(wrist, shoulder));
      if (direction && elbow) {
        const straight = dist(shoulder, wrist) / (dist(shoulder, elbow) + dist(elbow, wrist));
        arms[side] = { wrist, direction, straight };
        extended[side] = straight > STRAIGHT_ARM && direction[1] > RAISED_ARM;
      }
      const hand = hands[side];
      open[side] = hand !== undefined && hand.openness > OPEN_HAND && hand.forward > PALM_FORWARD;
      loom[side] = inLoom(side, arms[side], nose);
    }
    if (hands.right && !repeated) {
      if (hands.right.openness > OPEN_HAND) s.fists = 0;
      if (hands.right.openness < CLOSED_HAND) {
        s.fists = t - s.fistAt <= FIST_MEMORY_MS ? s.fists + 1 : 1;
        s.fistAt = t;
      }
    }
    if (!extended.left && !extended.right) s.beamLocked = false;
    const { drawing, release } = bow(t, arms, extended, hands, open, loom, nose);
    const { lance, orb } = reach(t, arms, extended.right ?? false, loom.left ?? false, nose); // before the beam
    return {
      BOW_DRAWING: drawing,
      BOW_RELEASE: release,
      ZOLTRAAK_BEAM: beam(arms, extended, open, loom),
      BARRIER_SHIELD: barrier(arms, open),
      EARTH_SHATTER: shatter(t, arms, nose),
      LANCE_THRUST: lance,
      ORB_THROW: orb,
      RAIN_CALL: rain(arms, body, nose),
      NOVA_BURST: nova(t, arms),
      MINE_PLANT: mine(t, arms, loom),
    };
  }

  /** The state machine. Returns true on the one frame where a cast starts. */
  function advance(t: number, matched: Record<Gesture, boolean>, repeated: boolean): boolean {
    for (const g of GESTURES) {
      if (!matched[g]) s.counts[g] = 0;
      else if (!(repeated && BY_HAND.includes(g)) && s.counts[g]++ === 0) s.since[g] = t;
    }
    if (s.pose !== 'IDLE') {
      if (!MOMENTS.includes(s.pose) && matched[s.pose as Gesture]) {
        s.lost = 0;
        s.heldAt = t;
      } else {
        s.lost++;
      }
      if (s.lost > 1 && t - s.heldAt >= LOSS_MS) Object.assign(s, { pose: 'IDLE', charge: 0, aim: FORWARD });
    }
    if (t - lastCast < COOLDOWN_MS) return false;
    const ready = (g: Gesture) => s.counts[g] > 1 && t - s.since[g] >= (HOLDS[g] ?? HOLD_MS);
    let start: Gesture | undefined;
    if (s.pose === 'BOW_DRAWING' && ready('BOW_RELEASE')) start = 'BOW_RELEASE';
    else if (s.pose !== 'EARTH_SHATTER' && ready('EARTH_SHATTER')) start = 'EARTH_SHATTER';
    else if (s.pose === 'IDLE') start = STARTS.find(ready);
    if (!start) return false;
    s.pose = start;
    s.lost = 0;
    s.heldAt = t;
    if (start === 'BOW_DRAWING' || start === 'BOW_RELEASE') s.beamLocked = true; // the bow arm must relax first
    if (start === 'BOW_DRAWING') {
      s.seenClosed = false;
      s.draws = [];
      return false;
    }
    if (start === 'BOW_RELEASE') {
      s.bowSpent = true;
      s.counts.BOW_DRAWING = 0;
    } else {
      s.charge = 0;
    }
    if (start === 'LANCE_THRUST' || start === 'ORB_THROW') {
      s.aim = s.reachAim;
      s.reach = 'spent'; // the arm must relax before it casts again, whatever the hand does
    } else if (start !== 'BOW_RELEASE' && start !== 'ZOLTRAAK_BEAM') {
      s.aim = FORWARD;
    }
    if (start === 'ZOLTRAAK_BEAM' && s.reach) s.reach = 'beam'; // closing the hand now is no lance
    if (start === 'NOVA_BURST') {
      s.crossedAt = -Infinity;
      s.counts.NOVA_BURST = 0; // or arms kept wide would cast again
    }
    if (start === 'EARTH_SHATTER') {
      s.raisedAt = -Infinity;
      s.counts.EARTH_SHATTER = 0; // or low hands would keep the slam "held"
    }
    lastCast = t;
    return true;
  }

  return (frame: Frame): PoseMessage => {
    let body = readBody(frame);
    let cast = false;
    if (body) {
      s.badFrames = 0;
      s.seenAt = frame.t;
      s.tracking = true;
    } else {
      s.badFrames++;
      if (!s.tracking || (s.badFrames > 1 && frame.t - s.seenAt >= LOSS_MS)) s = reset();
    }
    if (s.tracking) {
      const repeated = frame.repeated ?? false;
      // A short dropout keeps the current pose and matches nothing.
      cast = advance(frame.t, match(frame.t, body ?? {}, body ? matchHands(frame) : {}, repeated), repeated);
    }
    body ??= {};
    return {
      v: 1, type: 'pose', seq: seq++, t_ms: frame.t, tracking: s.tracking, spell_pose: s.pose,
      charge: s.pose === 'IDLE' ? 0 : s.charge, aim_dir: [...s.aim],
      hand_pos: { left: body[15] ? [...body[15]] : null, right: body[16] ? [...body[16]] : null },
      element: null, cast_trigger: cast,
    };
  };
}
