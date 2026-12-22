"""MediaPipe Tasks wrapper: an image in, a Frame of landmarks out."""

import hashlib
import ssl
import urllib.request
from pathlib import Path

import certifi
import mediapipe as mp
from mediapipe.tasks.python import BaseOptions, vision

from .frames import Frame, Hand

MODEL_DIR = Path(__file__).resolve().parent.parent / "models"
BASE_URL = "https://storage.googleapis.com/mediapipe-models/"
MODELS = {
    "pose_landmarker_full.task": (
        "pose_landmarker/pose_landmarker_full/float16/1/",
        "5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1",
    ),
    "hand_landmarker.task": (
        "hand_landmarker/hand_landmarker/float16/1/",
        "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1",
    ),
}


def ensure_model(name):
    """Returns the local path, downloading and verifying on first use."""
    path = MODEL_DIR / name
    folder, expected = MODELS[name]
    if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == expected:
        return path
    print(f"Downloading {name} (first run only)...")
    MODEL_DIR.mkdir(exist_ok=True)
    part = path.with_suffix(".part")
    context = ssl.create_default_context()
    context.load_verify_locations(certifi.where())
    try:
        with urllib.request.urlopen(BASE_URL + folder + name, timeout=30, context=context) as response:
            data = response.read()
    except OSError as error:
        raise SystemExit(
            f"Cannot download {name}: {error}\nThe first run needs internet access. "
            f"Offline, put the file in {MODEL_DIR} yourself."
        )
    if hashlib.sha256(data).hexdigest() != expected:
        raise SystemExit(f"{name} failed its SHA-256 check, so it was not saved. Try again.")
    part.write_bytes(data)
    part.replace(path)
    return path


class Tracker:
    def __init__(self):
        def options(cls, model, **extra):
            return cls(
                base_options=BaseOptions(model_asset_path=str(ensure_model(model))),
                running_mode=vision.RunningMode.VIDEO,
                **extra,
            )

        self.pose = vision.PoseLandmarker.create_from_options(
            options(vision.PoseLandmarkerOptions, "pose_landmarker_full.task")
        )
        self.hands = vision.HandLandmarker.create_from_options(
            options(vision.HandLandmarkerOptions, "hand_landmarker.task", num_hands=2)
        )

    def detect(self, rgb, t_ms):
        """`rgb` is the unmirrored camera image. `t_ms` must increase on every call."""
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
        aspect = rgb.shape[1] / rgb.shape[0]
        frame = Frame(t_ms)
        pose = self.pose.detect_for_video(image, t_ms)
        hands = self.hands.detect_for_video(image, t_ms)
        if pose.pose_world_landmarks:
            frame.pose = [(p.x, p.y, p.z, p.visibility) for p in pose.pose_world_landmarks[0]]
            frame.image = [(p.x * aspect, p.y) for p in pose.pose_landmarks[0]]
        for points, world in zip(hands.hand_landmarks, hands.hand_world_landmarks):
            at = (points[0].x * aspect, points[0].y)
            frame.hands.append(Hand(at, [(p.x, p.y, p.z) for p in world]))
        return frame

    def close(self):
        self.pose.close()
        self.hands.close()
