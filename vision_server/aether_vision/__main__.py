"""python -m aether_vision"""

import argparse
import sys
import time

import cv2
import numpy as np

from . import debug_view, frames
from .gestures import Engine
from .server import HOST, PoseServer

WINDOW = "Aether Forge vision"
MAC_HELP = (
    "\nOn macOS, allow the camera for your terminal app in System Settings > Privacy & Security > Camera, "
    "then quit and reopen the terminal."
)


def camera_error(what):
    return SystemExit(
        f"{what} Check that it is connected, not in use by another app, or try --camera 1."
        + (MAC_HELP if sys.platform == "darwin" else "")
    )


def live_frames(index, now_ms):
    """Yields (Frame, BGR image) from the webcam."""
    from .tracker import Tracker  # imported late so --replay does not load MediaPipe

    tracker = Tracker()
    camera = cv2.VideoCapture(index)
    try:
        if not camera.isOpened():
            raise camera_error(f"Cannot open camera {index}.")
        last_ms, last_good = -1, time.monotonic()
        while True:
            ok, image = camera.read()
            if not ok:
                if time.monotonic() - last_good > 3:
                    raise camera_error(f"Camera {index} is not delivering frames.")
                time.sleep(0.01)
                continue
            last_good = time.monotonic()
            last_ms = max(now_ms(), last_ms + 1)  # MediaPipe needs increasing timestamps
            yield tracker.detect(cv2.cvtColor(image, cv2.COLOR_BGR2RGB), last_ms), image
    finally:
        camera.release()
        tracker.close()


def replay_frames(path, now_ms):
    """Yields recorded frames at their recorded pace, on a black image."""
    try:
        with open(path, encoding="utf-8") as file:
            recorded = [frames.load(line) for line in file if line.strip()]
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise SystemExit(f"Cannot replay {path}: {error}")
    if not recorded:
        raise SystemExit(f"Nothing to replay in {path}.")
    offset = now_ms() - recorded[0].t_ms
    for frame in recorded:
        frame.t_ms += offset
        time.sleep(max(frame.t_ms - now_ms(), 0) / 1000)
        aspect = 4 / 3
        yield frame, np.full((480, int(480 * aspect), 3), 40, np.uint8)


def run(args):
    start = time.monotonic()

    def now_ms():
        return int((time.monotonic() - start) * 1000)

    server = PoseServer(args.port)
    try:
        server.start()
    except OSError as error:
        raise SystemExit(f"Cannot listen on {HOST}:{args.port}: {error}. Is the server already running? Try --port.")
    print(f"Listening on ws://{HOST}:{server.port}. Press Ctrl+C" + ("" if args.no_window else ", q or Esc") + " to quit.")

    source = replay_frames(args.replay, now_ms) if args.replay else live_frames(args.camera, now_ms)
    record = None
    engine = Engine()
    fps, last = 0.0, time.monotonic()
    try:
        if args.record:
            record = open(args.record, "w", encoding="utf-8")
        for frame, image in source:
            message = engine.step(frame)
            server.publish(message)
            if record:
                record.write(frames.dump(frame) + "\n")
            now = time.monotonic()
            fps += 0.1 * (1 / max(now - last, 1e-3) - fps)
            last = now
            if not args.no_window:
                cv2.imshow(WINDOW, debug_view.draw(image, frame, message, engine.values, fps))
                if cv2.waitKey(1) & 0xFF in (ord("q"), 27):
                    break
    finally:
        source.close()
        if record:
            record.close()
        server.stop()
        cv2.destroyAllWindows()


def main():
    parser = argparse.ArgumentParser(prog="python -m aether_vision", description="Aether Forge webcam server")
    parser.add_argument("--camera", type=int, default=0, help="camera index (default 0)")
    parser.add_argument("--port", type=int, default=8765, help="WebSocket port (default 8765)")
    parser.add_argument("--no-window", action="store_true", help="run without the debug view")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--replay", metavar="FILE", help="use recorded landmarks instead of the camera")
    source.add_argument("--record", metavar="FILE", help="save landmarks (never images) to FILE")
    try:
        run(parser.parse_args())
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
