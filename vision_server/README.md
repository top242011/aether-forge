# Vision server

Turns webcam gestures into the messages in [docs/WS_CONTRACT.md](../docs/WS_CONTRACT.md). Camera frames are
processed in this process only and are never saved or sent.

**Usage metrics:** the MediaPipe library itself connects to `play.googleapis.com` while it runs, to send Google
usage logs. It has no documented off switch. To stop it, block that host for Python with a firewall
(for example LuLu or Little Snitch).

## Install and run

Python 3.11 or newer. On macOS, OpenCV needs macOS 13 or newer.

```sh
cd vision_server
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m aether_vision
```

The first run downloads two models (about 17 MB) into `models/`. Quit with `q`, `Esc` or Ctrl+C.

| Option | Meaning |
|---|---|
| `--camera N` | Camera index, default 0 |
| `--port N` | Default 8765, which is what the game expects |
| `--no-window` | No debug view |
| `--record FILE` | Save landmarks (no images) as JSON lines |
| `--replay FILE` | Play a recording once, without a camera |

## Gestures

Sit or stand so that your head, both shoulders and your raised hands are in the picture.

| Spell | How |
|---|---|
| Bow | Point one arm at the screen at shoulder height, **hand in a fist**. Bring the other fist to your cheek. Further apart = more charge |
| Release | Open the drawing hand, or pull it quickly back past your ear |
| Cancel the bow | Lower your arms |
| Beam | Push one **open palm** straight at the camera, other hand down. Relax the arm before the next one |
| Barrier | Both open palms towards the camera at chest height, not crossed. Lasts while held |
| Shatter | Both hands well above your head, then slam them down fast |

## Calibrate

The debug view lists each value being compared, its threshold, and green or red for pass or fail.
Make a gesture, find the red line that should be green, and change that number in
`aether_vision/config.py`. Then check two minutes of normal movement gives no cast. To compare settings on the
same movements, record once with `--record moves.jsonl` and replay it after each change.

## Troubleshooting

| Problem | Fix |
|---|---|
| Cannot open camera | Close other apps using it, or try `--camera 1` |
| macOS: no permission | System Settings > Privacy & Security > Camera, allow your terminal, restart the terminal |
| Model download fails | Check the connection. On python.org Python for macOS run `Install Certificates.command`. Or place the files in `models/` by hand |
| `NOT TRACKING` | Get both shoulders into the picture, add light |
| Hand lines missing | Move closer: the hand model needs to see the hand clearly |
| Game stays on `MOUSE` | The game must be served from `localhost:5173` or `127.0.0.1:5173` |
| Linux: `libEGL.so.1` missing | `apt install libegl1 libgles2 libgl1` |

## Tests

```sh
pip install -r requirements-dev.txt
pytest
```
