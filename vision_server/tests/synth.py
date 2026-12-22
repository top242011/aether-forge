"""Synthetic people, described in contract axes and shoulder widths, emitted as MediaPipe landmarks."""

import math
from dataclasses import dataclass, replace

from aether_vision.frames import Frame, Hand
from aether_vision.gestures import Engine

FRAME_MS = 33
SHOULDER = {"left": (-0.5, 0.0, 0.0), "right": (0.5, 0.0, 0.0)}
NOSE = (0.0, 0.7, -0.3)
INDEX = {"left": (11, 13, 15), "right": (12, 14, 16)}
FIST, OPEN = 0.95, 1.9


@dataclass(frozen=True)
class Side:
    wrist: tuple
    bent: bool = False
    openness: float | None = OPEN  # None: the hand landmarker missed this hand
    facing: bool = True


@dataclass(frozen=True)
class Person:
    left: Side = Side((-0.65, -1.5, 0.0), facing=False)
    right: Side = Side((0.65, -1.5, 0.0), facing=False)


REST = Person()
BOW_ARM = Side((-0.6, 0.1, -1.55), openness=FIST, facing=False)
DRAW = Person(BOW_ARM, Side((0.15, 0.5, -0.15), bent=True, openness=FIST))
LOOSE = replace(DRAW, right=replace(DRAW.right, openness=OPEN))
SNAPPED = replace(DRAW, right=replace(DRAW.right, wrist=(0.8, 0.55, 0.35)))
BEAM = replace(REST, right=Side((0.55, 0.0, -1.55)))
BARRIER = Person(Side((-0.45, -0.25, -0.75), bent=True), Side((0.45, -0.25, -0.75), bent=True))
RAISED = Person(Side((-0.6, 1.4, -0.2)), Side((0.6, 1.4, -0.2)))
SLAMMED = Person(Side((-0.5, -0.9, -0.5), facing=False), Side((0.5, -0.9, -0.5), facing=False))


def mirror(person):
    """The same gesture with the other hand."""

    def flip(side):
        return replace(side, wrist=(-side.wrist[0], *side.wrist[1:]))

    return Person(flip(person.right), flip(person.left))


def between(a, b, t):
    def side(p, q):
        wrist = tuple(x + (y - x) * t for x, y in zip(p.wrist, q.wrist))
        return replace(q if t >= 0.5 else p, wrist=wrist)

    return Person(side(a.left, b.left), side(a.right, b.right))


def hand_points(side, openness, facing):
    mirror_x = 1 if side == "right" else -1
    points = [(0.0, 0.0, 0.0)] * 21
    for finger, x in enumerate((0.03, 0.01, -0.01, -0.03)):
        knuckle = (x * mirror_x, -0.09, 0.0)
        if not facing:
            knuckle = (0.0, -0.09, x)
        points[5 + finger * 4] = knuckle
        points[8 + finger * 4] = tuple(c * openness for c in knuckle)
    return points


def frame(person, t_ms, scale=0.38, offset=(0.0, 0.0, 0.0)):
    """`scale` is the shoulder width in metres; it also shrinks the person in the image."""
    body = {0: NOSE, 11: SHOULDER["left"], 12: SHOULDER["right"]}
    for name, (shoulder, elbow, wrist) in INDEX.items():
        side = getattr(person, name)
        middle = [(a + b) / 2 for a, b in zip(SHOULDER[name], side.wrist)]
        if side.bent:
            middle[0] += 0.6 if name == "right" else -0.6
        body[elbow], body[wrist] = tuple(middle), side.wrist

    def metres(p):  # contract axes -> MediaPipe: x image right, y down
        x, y, z = p
        return (-x * scale + offset[0], -y * scale + offset[1], z * scale + offset[2])

    def image(p):
        return (0.67 - p[0] * scale / 2, 0.5 - p[1] * scale / 2)

    pose = [(0.0, 0.0, 0.0, 0.0)] * 33
    points = [(0.0, 0.0)] * 33
    for i, p in body.items():
        pose[i] = (*metres(p), 0.99)
        points[i] = image(p)
    hands = [
        Hand(image(side.wrist), hand_points(name, side.openness, side.facing))
        for name in ("left", "right")
        if (side := getattr(person, name)).openness is not None
    ]
    return Frame(t_ms, pose, points, hands)


class Run:
    """Feeds an engine and remembers every message."""

    def __init__(self, **frame_args):
        self.engine, self.t, self.person, self.messages = Engine(), 0, REST, []
        self.frame_args = frame_args

    def feed(self, f):
        self.messages.append(self.engine.step(f))
        return self

    def hold(self, person, frames=15):
        for _ in range(frames):
            self.t += FRAME_MS
            self.feed(frame(person, self.t, **self.frame_args))
        self.person = person
        return self

    def move(self, person, frames=8):
        start = self.person
        for i in range(1, frames + 1):
            self.hold(between(start, person, i / frames), 1)
        self.person = person
        return self

    def empty(self, frames):
        for _ in range(frames):
            self.t += FRAME_MS
            self.feed(Frame(self.t))
        return self

    @property
    def casts(self):
        return [m["spell_pose"] for m in self.messages if m["cast_trigger"]]

    @property
    def poses(self):
        seen = []
        for m in self.messages:
            if not seen or seen[-1] != m["spell_pose"]:
                seen.append(m["spell_pose"])
        return seen

    @property
    def last(self):
        return self.messages[-1]


def wave(run, frames=90):
    for i in range(frames):
        x = 0.9 + 0.35 * math.sin(i / 3)
        run.hold(replace(REST, right=Side((x, 0.75, -0.3), bent=True)), 1)
