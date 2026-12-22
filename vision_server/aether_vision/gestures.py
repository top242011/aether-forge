"""Landmarks in, contract messages out. No camera or MediaPipe code here."""

import math
from collections import deque
from dataclasses import dataclass

from . import config as cfg
from .filters import OneEuro

NOSE = 0
SHOULDERS = (11, 12)  # the player's left, right
ARMS = {"left": (11, 13, 15), "right": (12, 14, 16)}  # shoulder, elbow, wrist
OTHER = {"left": "right", "right": "left"}
BODY = (NOSE, 11, 12, 13, 14, 15, 16)
FORWARD = (0.0, 0.0, -1.0)
CASTS = ("BOW_RELEASE", "ZOLTRAAK_BEAM", "EARTH_SHATTER", "BARRIER_SHIELD")


def _sub(a, b):
    return tuple(x - y for x, y in zip(a, b))


def _unit(v):
    n = math.hypot(*v)
    return tuple(x / n for x in v) if n > 1e-9 else None


def _sane(point):
    return all(math.isfinite(c) and abs(c) < 100 for c in point)


@dataclass
class Arm:
    wrist: tuple
    direction: tuple  # unit vector, shoulder to wrist
    straight: float


def hand_shape(points, side):
    """(openness, how much the palm faces the webcam), or None if degenerate."""
    if len(points) != 21 or not all(_sane(p) for p in points):
        return None
    wrist = points[0]
    knuckles = sum(math.dist(wrist, points[i]) for i in (5, 9, 13, 17))
    a, b = _sub(points[5], wrist), _sub(points[17], wrist)
    normal = _unit((a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]))
    if knuckles < 1e-6 or normal is None:
        return None
    openness = sum(math.dist(wrist, points[i]) for i in (8, 12, 16, 20)) / knuckles
    # MediaPipe z points away from the webcam, and the two hands are mirror images.
    return openness, -normal[2] if side == "right" else normal[2]


def match_hands(frame):
    """Give each detected hand to the nearest pose wrist in the image. Ignores MediaPipe's handedness."""
    if not frame.hands or frame.image is None:
        return {}
    width = math.dist(frame.image[11], frame.image[12])
    limit = max(cfg.HAND_MATCH * width, 0.1)
    pairs = sorted(
        (math.dist(hand.at, frame.image[ARMS[side][2]]), i, side)
        for i, hand in enumerate(frame.hands)
        for side in ARMS
    )
    found, used = {}, set()
    for distance, i, side in pairs:
        if distance <= limit and i not in used and side not in found:
            shape = hand_shape(frame.hands[i].points, side)
            if shape:
                found[side] = shape
                used.add(i)
    return found


class Engine:
    def __init__(self):
        self.last_cast_ms = -10**9
        self.values = []  # (name, value, operator, threshold, passed) for the debug view
        self._reset()

    def _reset(self):
        self.tracking = False
        self.bad_frames = 0
        self.pose = "IDLE"
        self.lost = 0
        self.counts = {}
        self.charge = 0.0
        self.aim = FORWARD
        self.bow_side = None
        self.seen_closed = False
        self.draw_history = deque(maxlen=cfg.SNAP_WINDOW)  # (distance behind nose, height)
        self.bow_spent = False  # released, and the draw stance has not been broken since
        self.beam_locked = False
        self.raised_frames = 0
        self.raised_ms = None
        self.filters = {i: OneEuro() for i in BODY}

    def _check(self, name, value, op, threshold):
        passed = value > threshold if op == ">" else value < threshold
        self.values.append((name, value, op, threshold, passed))
        return passed

    def _body(self, frame):
        """Filtered points in contract axes and shoulder widths, or None if the shoulders are unusable."""
        if frame.pose is None or len(frame.pose) < 33:
            return None

        def visible(i):
            *point, visibility = frame.pose[i]
            return visibility >= cfg.MIN_VISIBILITY and _sane(point)

        if not all(visible(i) for i in SHOULDERS):
            return None
        left, right = (frame.pose[i][:3] for i in SHOULDERS)
        width = math.dist(left, right)
        if width < cfg.MIN_SHOULDER_M:
            return None
        mid = [(a + b) / 2 for a, b in zip(left, right)]
        body = {}
        for i in BODY:
            if not visible(i):
                self.filters[i] = OneEuro()
                continue
            x, y, z = ((c - m) / width for c, m in zip(frame.pose[i][:3], mid))
            # Turn MediaPipe's axes (x image right, y down) into the contract's. This also un-mirrors.
            body[i] = self.filters[i]((-x, -y, z), frame.t_ms)
        return body

    def step(self, frame):
        self.values = []
        body = self._body(frame)
        if body is None:
            self.bad_frames += 1
            if not self.tracking or self.bad_frames >= cfg.LOSS_FRAMES:
                self._reset()
                return self._message(frame.t_ms, {}, False)
            body = {}  # a short dropout: keep the current pose, match nothing
        else:
            self.bad_frames = 0
            self.tracking = True
        conditions = self._conditions(frame.t_ms, body, match_hands(frame) if body else {})
        cast = self._advance(frame.t_ms, conditions)
        return self._message(frame.t_ms, body, cast)

    def _conditions(self, t_ms, body, hands):
        arms = {}
        for side, (s, e, w) in ARMS.items():
            if not all(i in body for i in (s, e, w)):
                continue
            direction = _unit(_sub(body[w], body[s]))
            length = math.dist(body[s], body[e]) + math.dist(body[e], body[w])
            if direction:
                arms[side] = Arm(body[w], direction, math.dist(body[s], body[w]) / length)
        nose = body.get(NOSE)
        open_hands = {}
        for side, (openness, forward) in hands.items():
            is_open = self._check(f"{side} hand open", openness, ">", cfg.OPEN_HAND)
            faces = self._check(f"{side} palm forward", forward, ">", cfg.PALM_FORWARD)
            open_hands[side] = is_open and faces

        extended = {}
        for side, arm in arms.items():
            straight = self._check(f"{side} arm straight", arm.straight, ">", cfg.STRAIGHT_ARM)
            raised = self._check(f"{side} arm raised", arm.direction[1], ">", cfg.RAISED_ARM)
            extended[side] = straight and raised
        if not any(extended.values()):
            self.beam_locked = False

        conditions = {}
        conditions["BOW_DRAWING"], conditions["BOW_RELEASE"] = self._bow(arms, extended, hands, nose)
        conditions["ZOLTRAAK_BEAM"] = self._beam(arms, extended, open_hands)
        conditions["BARRIER_SHIELD"] = self._barrier(arms, open_hands)
        conditions["EARTH_SHATTER"] = self._shatter(t_ms, arms, nose)
        return conditions

    def _bow(self, arms, extended, hands, nose):
        drawing = release = False
        if nose is None:
            return False, False
        sides = [self.bow_side] if self.pose == "BOW_DRAWING" else list(ARMS)
        for side in sides:
            bow, draw = arms.get(side), arms.get(OTHER[side])
            if not (bow and draw and extended[side]):
                continue
            face = self._check(f"{OTHER[side]} draw hand to face", math.dist(draw.wrist, nose), "<", cfg.BOW_FACE_DIST)
            drawing = face and draw.straight < cfg.STRAIGHT_ARM
            moved_back = 0.0
            if self.pose == "BOW_DRAWING":
                shape = hands.get(OTHER[side])
                if shape and shape[0] < cfg.CLOSED_HAND:
                    self.seen_closed = True
                opened = face and self.seen_closed and shape is not None and shape[0] > cfg.OPEN_HAND
                # Horizontal distance only, so lowering the hand is not a snap.
                away = math.hypot(draw.wrist[0] - nose[0], draw.wrist[2] - nose[2])
                self.draw_history.append((away, draw.wrist[1]))
                moved_back = away - min(a for a, _ in self.draw_history)
                dropped = max(h for _, h in self.draw_history) - draw.wrist[1]
                snapped = self._check("snap back", moved_back, ">", cfg.SNAP_DIST)
                release = (opened or snapped) and dropped < cfg.SNAP_MAX_DROP
            if drawing or release:
                self.bow_side = side
                if drawing and not release and moved_back < cfg.SNAP_STILL:
                    sep = math.dist(bow.wrist, draw.wrist)
                    span = cfg.CHARGE_MAX_SEP - cfg.CHARGE_MIN_SEP
                    self.charge = min(max((sep - cfg.CHARGE_MIN_SEP) / span, 0.0), 1.0)
                    self.aim = bow.direction
                break
        if not drawing:
            self.bow_spent = False
        return drawing and not self.bow_spent, release

    def _beam(self, arms, extended, open_hands):
        for side, arm in arms.items():
            other = arms.get(OTHER[side])
            if not extended[side]:
                continue
            forward = self._check(f"{side} arm forward", -arm.direction[2], ">", cfg.BEAM_FORWARD)
            other_low = other is None or other.wrist[1] < cfg.BEAM_OTHER_LOW
            if forward and other_low and open_hands.get(side) and not self.beam_locked:
                if self.pose in ("IDLE", "ZOLTRAAK_BEAM"):
                    self.aim = arm.direction
                return True
        return False

    def _barrier(self, arms, open_hands):
        if len(arms) < 2:
            return False
        left, right = arms["left"].wrist, arms["right"].wrist
        return (
            all(open_hands.get(side) for side in ARMS)
            and all(cfg.BARRIER_MIN_Y < w[1] < cfg.BARRIER_MAX_Y for w in (left, right))
            and all(w[2] < -cfg.BARRIER_FORWARD for w in (left, right))
            and 0 < right[0] - left[0] < cfg.BARRIER_MAX_SEP  # not crossed
        )

    def _shatter(self, t_ms, arms, nose):
        if len(arms) < 2 or nose is None:
            self.raised_frames = 0
            return False
        heights = [arm.wrist[1] for arm in arms.values()]
        if self._check("hands above nose", min(heights) - nose[1], ">", cfg.SHATTER_RAISE):
            self.raised_frames += 1
            if self.raised_frames >= cfg.HOLD_FRAMES:
                self.raised_ms = t_ms
            return False
        self.raised_frames = 0
        low = self._check("highest hand", max(heights), "<", cfg.SHATTER_LOW)
        slamming = self.counts.get("EARTH_SHATTER", 0) > 0  # already counting: the window was met
        recent = self.raised_ms is not None and t_ms - self.raised_ms <= cfg.SHATTER_WINDOW_MS
        return low and (slamming or recent)

    def _advance(self, t_ms, conditions):
        """The state machine. Returns True on the one frame where a cast starts."""
        for name, matched in conditions.items():
            self.counts[name] = self.counts.get(name, 0) + 1 if matched else 0
        if self.pose != "IDLE":
            # A release is a moment, not something to hold: it just times out.
            held = self.pose != "BOW_RELEASE" and conditions.get(self.pose)
            self.lost = 0 if held else self.lost + 1
            if self.lost >= cfg.LOSS_FRAMES:
                self.pose, self.charge, self.aim = "IDLE", 0.0, FORWARD
        if t_ms - self.last_cast_ms < cfg.COOLDOWN_MS:
            return False

        def ready(name):
            return self.counts.get(name, 0) >= cfg.HOLD_FRAMES

        start = None
        if self.pose == "BOW_DRAWING" and ready("BOW_RELEASE"):
            start = "BOW_RELEASE"
        elif self.pose != "EARTH_SHATTER" and ready("EARTH_SHATTER"):
            start = "EARTH_SHATTER"
        elif self.pose == "IDLE":
            start = next((p for p in ("BOW_DRAWING", "BARRIER_SHIELD", "ZOLTRAAK_BEAM") if ready(p)), None)
        if start is None:
            return False
        self.pose, self.lost = start, 0
        if start in ("BOW_DRAWING", "BOW_RELEASE"):
            self.beam_locked = True  # the bow arm must relax before it can fire a beam
        if start == "BOW_DRAWING":
            self.seen_closed = False
            self.draw_history.clear()
            return False
        if start == "BOW_RELEASE":
            self.bow_spent = True
            self.counts["BOW_DRAWING"] = 0
        else:
            self.charge = 0.0
        if start in ("EARTH_SHATTER", "BARRIER_SHIELD"):
            self.aim = FORWARD
        if start == "EARTH_SHATTER":
            self.raised_ms = None
            self.counts["EARTH_SHATTER"] = 0  # or low hands would keep the slam "held"
        self.last_cast_ms = t_ms
        return start in CASTS

    def _message(self, t_ms, body, cast):
        def rounded(v):
            return [round(c, 4) for c in v]

        return {
            "v": 1,
            "type": "pose",
            "t_ms": int(t_ms),
            "tracking": self.tracking,
            "spell_pose": self.pose,
            "charge": round(self.charge, 3) if self.pose != "IDLE" else 0.0,
            "aim_dir": rounded(self.aim),
            "hand_pos": {side: rounded(body[w]) if w in body else None for side, (_, _, w) in ARMS.items()},
            "element": None,
            "cast_trigger": cast,
        }
