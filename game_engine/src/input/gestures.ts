// Landmarks in, contract messages out: the browser copy of vision_server/aether_vision/gestures.py and config.py.
// Keep the two in step. The server counts frames at 30 a second; this counts time, because a page may see far fewer.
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
const SHATTER_RAISE = 0.45;
const SHATTER_LOW = -0.3;
const SHATTER_WINDOW_MS = 400;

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

const GESTURES = ['BOW_DRAWING', 'BOW_RELEASE', 'ZOLTRAAK_BEAM', 'BARRIER_SHIELD', 'EARTH_SHATTER'] as const;
type Gesture = (typeof GESTURES)[number];
/** These depend on the shape of a hand, so a repeated reading is no further evidence for them. */
const BY_HAND: readonly Gesture[] = ['BOW_RELEASE', 'ZOLTRAAK_BEAM', 'BARRIER_SHIELD'];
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

  function bow(t: number, arms: Sided<Arm>, extended: Sided<boolean>, hands: Sided<HandShape>, nose?: Point) {
    let drawing = false;
    let release = false;
    if (!nose) return { drawing, release };
    for (const side of s.pose === 'BOW_DRAWING' ? [s.bowSide] : SIDES) {
      const holding = arms[side];
      const draw = arms[OTHER[side]];
      if (!holding || !draw || !extended[side]) continue;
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

  function beam(arms: Sided<Arm>, extended: Sided<boolean>, open: Sided<boolean>) {
    for (const side of SIDES) {
      const arm = arms[side];
      const other = arms[OTHER[side]];
      if (!arm || !extended[side] || s.beamLocked || !open[side]) continue;
      if (-arm.direction[2] > BEAM_FORWARD && (!other || other.wrist[1] < BEAM_OTHER_LOW)) {
        if (s.pose === 'IDLE' || s.pose === 'ZOLTRAAK_BEAM') s.aim = arm.direction;
        return true;
      }
    }
    return false;
  }

  function barrier({ left, right }: Sided<Arm>, open: Sided<boolean>) {
    if (!left || !right || !open.left || !open.right) return false;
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

  function match(t: number, body: Joints, hands: Sided<HandShape>): Record<Gesture, boolean> {
    const arms: Sided<Arm> = {};
    const extended: Sided<boolean> = {};
    const open: Sided<boolean> = {};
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
    }
    if (!extended.left && !extended.right) s.beamLocked = false;
    const { drawing, release } = bow(t, arms, extended, hands, body[NOSE]);
    return {
      BOW_DRAWING: drawing,
      BOW_RELEASE: release,
      ZOLTRAAK_BEAM: beam(arms, extended, open),
      BARRIER_SHIELD: barrier(arms, open),
      EARTH_SHATTER: shatter(t, arms, body[NOSE]),
    };
  }

  /** The state machine. Returns true on the one frame where a cast starts. */
  function advance(t: number, matched: Record<Gesture, boolean>, repeated: boolean): boolean {
    for (const g of GESTURES) {
      if (!matched[g]) s.counts[g] = 0;
      else if (!(repeated && BY_HAND.includes(g)) && s.counts[g]++ === 0) s.since[g] = t;
    }
    if (s.pose !== 'IDLE') {
      // A release is a moment, not something to hold: it just times out.
      if (s.pose !== 'BOW_RELEASE' && matched[s.pose as Gesture]) {
        s.lost = 0;
        s.heldAt = t;
      } else {
        s.lost++;
      }
      if (s.lost > 1 && t - s.heldAt >= LOSS_MS) Object.assign(s, { pose: 'IDLE', charge: 0, aim: FORWARD });
    }
    if (t - lastCast < COOLDOWN_MS) return false;
    const ready = (g: Gesture) => s.counts[g] > 1 && t - s.since[g] >= HOLD_MS;
    let start: Gesture | undefined;
    if (s.pose === 'BOW_DRAWING' && ready('BOW_RELEASE')) start = 'BOW_RELEASE';
    else if (s.pose !== 'EARTH_SHATTER' && ready('EARTH_SHATTER')) start = 'EARTH_SHATTER';
    else if (s.pose === 'IDLE') start = (['BOW_DRAWING', 'BARRIER_SHIELD', 'ZOLTRAAK_BEAM'] as const).find(ready);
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
    if (start === 'EARTH_SHATTER' || start === 'BARRIER_SHIELD') s.aim = FORWARD;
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
      // A short dropout keeps the current pose and matches nothing.
      cast = advance(frame.t, match(frame.t, body ?? {}, body ? matchHands(frame) : {}), frame.repeated ?? false);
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
