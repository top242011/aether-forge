# WebSocket Contract (v1)

The vision server listens on `ws://127.0.0.1:8765`, and the game connects as a client.
The TypeScript mirror is `PoseMessage` in `game_engine/src/config/contracts.ts`. Change both together.

The server binds to loopback only and rejects any `Origin` other than the game's
(`http://localhost:5173`, `http://127.0.0.1:5173`). Without this, any website open in the browser could read
the player's pose. Camera frames never leave the Python process.

## Message

One JSON text message per processed camera frame, about 30 per second. All fields are always present.

```json
{
  "v": 1,
  "type": "pose",
  "seq": 1042,
  "t_ms": 34733,
  "tracking": true,
  "spell_pose": "BOW_DRAWING",
  "charge": 0.72,
  "aim_dir": [0.12, 0.05, -0.99],
  "hand_pos": { "left": [-0.35, 0.10, -1.20], "right": [0.40, 0.08, -0.30] },
  "element": null,
  "cast_trigger": false
}
```

| Field | Meaning |
|---|---|
| `seq` | Increases by 1 per message, restarts at 0 on each connection |
| `t_ms` | Milliseconds since server start, monotonic |
| `tracking` | `false` when shoulders are not reliably visible. Then `spell_pose` is `IDLE`, `charge` is 0, hands are `null` |
| `spell_pose` | `IDLE`, `BOW_DRAWING`, `BOW_RELEASE`, `ZOLTRAAK_BEAM`, `EARTH_SHATTER`, `BARRIER_SHIELD`. The page's own camera also knows `LANCE_THRUST`, `ORB_THROW`, `RAIN_CALL`, `NOVA_BURST` and `MINE_PLANT`; the server does not send them |
| `charge` | 0 to 1 |
| `aim_dir` | Unit vector in camera space |
| `hand_pos` | Wrist relative to the shoulder midpoint, in shoulder widths. `null` when that hand is not visible |
| `element` | Element ID, or `null` to keep the one selected in the game. v1 has no element gesture, so it is `null` |
| `cast_trigger` | `true` on exactly one message per cast |

**Axes:** +x is the player's right, +y is up, −z is forward (Three.js camera space). The server un-mirrors the
image, so moving the right hand right always increases x.

## Pose state machine

A pose must hold for 4 consecutive frames to start and be lost for 6 to end. After a cast there is a 300 ms cooldown.
These are starting values, to be tuned on a real webcam in Phase 6.

| Pose | Gesture | `cast_trigger` | Delivery |
|---|---|---|---|
| `BOW_DRAWING` | One arm extended, other hand pulled to the cheek. `charge` = draw distance | Never | None |
| `BOW_RELEASE` | Drawing hand opens or snaps back. Only valid after `BOW_DRAWING` | On entry | `ARROW` |
| `ZOLTRAAK_BEAM` | Arm extended forward, palm open | On entry | `BEAM` |
| `EARTH_SHATTER` | Both hands raised, then slammed down | On the slam | `SHATTER` |
| `BARRIER_SHIELD` | Both palms forward at chest height | On entry. Barrier lasts while held | `BARRIER` |

The pose overrides the forged delivery. Forged element and modifiers still apply. Other deliveries use mouse input.

## Client rules

- Process `cast_trigger` on every message. Only the continuous fields may skip to the newest message.
- Ignore messages that fail to parse, have another `v`, or contain non-finite numbers.
- No message for 500 ms, or `tracking: false`: switch the indicator to `MOUSE`.
- Reconnect after 1, 2, 4, then every 8 seconds. Never queue casts while disconnected.
