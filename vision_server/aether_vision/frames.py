"""One frame of landmarks: the only data that leaves the tracker, and all that --record saves."""

import json
from dataclasses import asdict, dataclass, field


@dataclass
class Hand:
    at: tuple  # wrist in the image, (x, y) in units of image height, not mirrored
    points: list  # 21 MediaPipe hand world landmarks (x, y, z), metres


@dataclass
class Frame:
    t_ms: int
    pose: list | None = None  # 33 pose world landmarks (x, y, z, visibility), MediaPipe axes
    image: list | None = None  # 33 pose image points (x, y), units of image height
    hands: list = field(default_factory=list)


def dump(frame: Frame) -> str:
    return json.dumps(asdict(frame))


def load(line: str) -> Frame:
    data = json.loads(line)
    data["hands"] = [Hand(**h) for h in data["hands"]]
    return Frame(**data)
