// The two-handed casting of docs/MAGIC.md: roots formed in the loom become the element (left) and the knots (right).
// Lengths are in shoulder widths. A root's shape is read in fingers.ts; the releases belong to gestures.ts.
import type { DeliveryId, ModifierId } from '../config/contracts';
import type { ElementId } from '../config/elements';
import { readRoot } from './fingers';
import { assignHands, LOSS_MS, type Frame, type Side } from './gestures';
import { NO_WEAVE, ROOT_ELEMENT, ROOT_KNOT, type Root, type WeaveState } from './weaveTypes';

const HOLD_MS = 250; // a root must be held this long to count, in at least two readings of the hand
const GONE_MS = 600; // a hand the model lost for less than this is still holding the root that counted
const MAX_KNOTS = 3;
const FADE_MS = 6000;
const DROP_MS = 1000;
const JUST_FORMED_MS = 600; // before a release: moving from the loom to the release takes up to about this long
const RECOIL_MS = 500; // after a release: the hand coming back in the same shape is not a new root

// The loom, as the wrist seen from its own shoulder.
const INWARD = 0.2; // the hand that draws a bow is further in, at the face
const OUTWARD = 1.1;
const AHEAD = 1.3; // the model puts a hand raised beside the shoulder up to 1.2 in front of it
const CHEST = -0.6;
const NOSE_HEIGHT = 0.7; // when the nose is not seen
const SLACK = 0.12; // a hand in the loom may stray this much further before it has left
const BENT = 0.82; // the arm is straight above this, as in gestures.ts
const RAISED = -0.45; // a straight arm this high is ahead or to the side, not hanging
const STILL = 0.25; // how far the hand may drift during the hold
const LOW = -0.8;
// Knuckles above the wrist, in palm lengths. Relaxed hands hang and look like roots; thumb and little finger lie level.
const UPRIGHT = -0.2;
const MIN_VISIBILITY = 0.5;
const MIN_SHOULDER_M = 0.1;

const SIDES = ['left', 'right'] as const;
const OTHER = { left: 'right', right: 'left' } as const;
const ARMS = { left: [11, 13, 15], right: [12, 14, 16] } as const; // shoulder, elbow, wrist
/** The hand's shape in each release, which is no root when it was formed only for that. */
const RELEASE_SHAPE: Partial<Record<DeliveryId, Root>> = {
  BEAM: 'leaf', BARRIER: 'leaf', LANCE: 'stone', ORB: 'stone', ARROW: 'stone',
};

type Spot = readonly [number, number];
interface Arm { spot: Spot; ahead: number; straight: boolean; low: boolean; seen: boolean }
interface HandHold {
  /** Being held, and not counted yet. */
  held: { root: Root; since: number; at: Spot; readings: number; seenAt: number; misses: number } | null;
  /** Counted, and not let go since. */
  spent: { root: Root; seenAt: number; misses: number } | null;
}
interface Woven { side: Side; root: Root; t: number }
/** What one frame says about a hand: a root, no root, or nothing at all because it was not seen. */
type Reading = Root | 'none' | 'unseen';

const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((v, i) => v - b[i]));

/** Both arms and the height of the nose, or null when the shoulders are unusable. */
function readArms(pose: Frame['pose']): (Record<Side, Arm> & { nose: number }) | null {
  if (!pose || pose.length < 33) return null;
  const at = (i: number) => pose[i].slice(0, 3);
  const seen = (i: number) => pose[i][3] >= MIN_VISIBILITY && at(i).every(Number.isFinite);
  if (!seen(11) || !seen(12)) return null;
  const width = dist(at(11), at(12));
  if (!(width >= MIN_SHOULDER_M)) return null;
  const arm = (side: Side): Arm => {
    const [shoulder, elbow, wrist] = ARMS[side].map(at);
    // MediaPipe has x to the image's right, where the left arm is, y down and z away from the camera.
    const [x, y, z] = wrist.map((v, i) => (v - shoulder[i]) / width);
    const reach = dist(shoulder, wrist) / (dist(shoulder, elbow) + dist(elbow, wrist));
    return {
      spot: [side === 'left' ? x : -x, -y], ahead: -z, straight: reach > BENT && -y > RAISED,
      low: -y < LOW, // even when unseen: hands on the lap are often below the picture
      seen: seen(ARMS[side][2]) && Number.isFinite(reach),
    };
  };
  const nose = seen(0) ? ((pose[11][1] + pose[12][1]) / 2 - pose[0][1]) / width : NOSE_HEIGHT;
  return { left: arm('left'), right: arm('right'), nose };
}

const inLoom = ({ spot: [out, up], ahead, straight }: Arm, nose: number, slack: number) =>
  !straight && out > -INWARD - slack && out < OUTWARD + slack && ahead < AHEAD + slack
  && up > CHEST - slack && up < nose + slack;

/** Follows the hands. `owned` is how many of each modifier the player has. */
export function createWeave(owned: () => Readonly<Record<ModifierId, number>>) {
  const fresh = () => ({
    hands: { left: { held: null, spent: null }, right: { held: null, spent: null } } as Record<Side, HandHold>,
    woven: [] as Woven[], // left roots choose the element, right roots are the knots; oldest first
    refused: null as ModifierId | null,
    lowSince: null as number | null,
    armsAt: -Infinity,
    recoil: null as { root: Root; until: number } | null,
  });
  let s = fresh();
  let state: WeaveState = NO_WEAVE;

  const knotsOf = () => s.woven.filter((w) => w.side === 'right');
  const elementOf = (): ElementId | null => {
    const last = s.woven.filter((w) => w.side === 'left').at(-1);
    return last ? ROOT_ELEMENT[last.root] : null;
  };
  const dropKnots = () => {
    s.woven = s.woven.filter((w) => w.side === 'left');
  };

  function count(side: Side, root: Root, t: number) {
    if (side === 'left') {
      if (ROOT_ELEMENT[root]) s.woven.push({ side, root, t });
      return;
    }
    const knots = knotsOf();
    if (knots.length >= MAX_KNOTS) return;
    if (knots.filter((k) => k.root === root).length < owned()[ROOT_KNOT[root]]) s.woven.push({ side, root, t });
    else s.refused = ROOT_KNOT[root];
  }

  function follow(side: Side, reading: Reading, at: Spot, t: number, repeated: boolean) {
    const hand = s.hands[side];
    const root = reading === 'none' || reading === 'unseen' ? null : reading;
    if (root && s.recoil?.root === root && t < s.recoil.until) hand.spent = { root, seenAt: t, misses: 0 };
    const { spent } = hand;
    if (spent && spent.root === root) {
      Object.assign(spent, { seenAt: t, misses: 0 });
    } else if (spent) {
      // One misread frame must not let the same root count again, and neither must a hand the model lost for a moment.
      if (reading !== 'unseen' && !repeated) spent.misses++;
      const away = t - spent.seenAt;
      if ((spent.misses > 1 && away >= LOSS_MS) || away >= GONE_MS) {
        hand.spent = null;
        if (side === 'right') s.refused = null;
      }
    }
    if (root && root !== spent?.root) {
      if (hand.held?.root !== root || dist(hand.held.at, at) > STILL) {
        hand.held = { root, since: t, at, readings: 0, seenAt: t, misses: 0 };
      }
      const { held } = hand;
      Object.assign(held, { seenAt: t, misses: 0 });
      if (!repeated) held.readings++;
      if (held.readings > 1 && t - held.since >= HOLD_MS) {
        hand.held = null;
        hand.spent = { root, seenAt: t, misses: 0 };
        if (side === 'right') s.refused = null;
        count(side, root, t);
      }
    } else if (hand.held && ++hand.held.misses > 1 && t - hand.held.seenAt >= LOSS_MS) {
      hand.held = null;
    }
  }

  function readHands(frame: Frame) {
    const { t, repeated = false } = frame;
    const arms = readArms(frame.pose);
    const usable = arms && frame.image && frame.image.length >= 33;
    const found = usable
      ? assignHands({ image: frame.image, hands: frame.hands.filter((h) => h.image.length > 0) }) : {};
    for (const side of SIDES) {
      const hand = s.hands[side];
      const arm = arms?.[side];
      if (!arms || !arm?.seen) {
        follow(side, 'unseen', [0, 0], t, repeated);
        continue;
      }
      if (arms[OTHER[side]].seen && arms[OTHER[side]].straight) {
        hand.held = null; // the other arm holds a bow or releases a spell, so this hand is not forming anything
        if (hand.spent) hand.spent.seenAt = t;
        continue;
      }
      if (!inLoom(arm, arms.nose, hand.held || hand.spent ? SLACK : 0)) {
        follow(side, 'none', arm.spot, t, false); // the body says so, however old the hands are
        continue;
      }
      const points = found[side]?.points;
      const upright = points && points[0][1] - points[9][1] > UPRIGHT * dist(points[0], points[9]);
      follow(side, points ? (upright && readRoot(points)) || 'none' : 'unseen', arm.spot, t, repeated);
    }
    if (arms) {
      if (!arms.left.low || !arms.right.low || t - s.armsAt >= GONE_MS) s.lowSince = null;
      if (arms.left.low && arms.right.low) s.lowSince ??= t;
      s.armsAt = t;
    }
  }

  return {
    /** The spell being woven after this frame. The same object while nothing changes. */
    step(frame: Frame): WeaveState {
      const { t } = frame;
      if (!Number.isFinite(t)) return state;
      readHands(frame);
      const last = knotsOf().at(-1);
      if (last && (t - last.t >= FADE_MS || (s.lowSince !== null && t - s.lowSince >= DROP_MS))) dropKnots();
      const forming = { left: s.hands.left.held?.root ?? null, right: s.hands.right.held?.root ?? null };
      const knots = knotsOf().map((k) => ROOT_KNOT[k.root]);
      const element = elementOf();
      if (forming.left !== state.forming.left || forming.right !== state.forming.right || element !== state.element
        || s.refused !== state.refused || knots.join() !== state.knots.join()) {
        state = { forming, element, knots, refused: s.refused };
      }
      return state;
    },
    /** Takes what was woven for a cast at `t`, and starts over. The element is null when no hand chose one. */
    release(delivery: DeliveryId, t: number): { element: ElementId | null; modifiers: ModifierId[] } {
      const shape = RELEASE_SHAPE[delivery];
      s.woven = s.woven.filter((w) => w.root !== shape || t - w.t > JUST_FORMED_MS);
      const cast = { element: elementOf(), modifiers: knotsOf().map((k) => ROOT_KNOT[k.root]) };
      s.woven = [];
      s.refused = null;
      s.recoil = shape ? { root: shape, until: t + RECOIL_MS } : null;
      for (const side of SIDES) if (s.hands[side].held?.root === shape) s.hands[side].held = null;
      return cast;
    },
    reset() {
      s = fresh();
      state = NO_WEAVE;
    },
  };
}
