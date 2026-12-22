"""Every tunable number. Lengths are in shoulder widths, origin at the shoulder midpoint.

Axes are the contract's: +x player's right, +y up, -z forward (towards the webcam).
Calibrate by watching the debug view, which shows each live value next to its threshold.
"""

# State machine (from the contract)
HOLD_FRAMES = 4  # a pose must hold this long to start
LOSS_FRAMES = 6  # and be missing this long to end
COOLDOWN_MS = 300  # no new pose this long after a cast

# Tracking
MIN_VISIBILITY = 0.5  # pose landmark visibility below this is treated as missing
MIN_SHOULDER_M = 0.10  # shoulder width in metres below this is degenerate
HAND_MATCH = 0.7  # max hand-to-pose-wrist distance in the image, in image shoulder widths

# One Euro filter on body points
MIN_CUTOFF = 1.5  # Hz. Lower is smoother when still
BETA = 0.5  # higher is less lag when moving fast
D_CUTOFF = 1.0  # Hz

# Hand shape: mean(wrist->tip) / mean(wrist->knuckle). About 1.9 open, 0.9 fist
OPEN_HAND = 1.55
CLOSED_HAND = 1.30
PALM_FORWARD = 0.4  # how much of the palm normal must point at the webcam (0..1)

# Arms
STRAIGHT_ARM = 0.82  # shoulder->wrist / (upper arm + forearm)
RAISED_ARM = -0.45  # min height of the arm direction; a hanging arm is -1

# Bow
BOW_FACE_DIST = 1.0  # drawing wrist to nose
CHARGE_MIN_SEP = 0.9  # wrist separation giving charge 0
CHARGE_MAX_SEP = 1.8  # wrist separation giving charge 1
SNAP_DIST = 0.35  # drawing wrist moves this far from the nose...
SNAP_WINDOW = 10  # ...within this many frames
SNAP_MAX_DROP = 0.3  # while dropping no more than this: lowering the hand is not a release
SNAP_STILL = 0.1  # charge and aim stop updating once the hand has moved this far back

# Beam
BEAM_FORWARD = 0.70  # forward part of the arm direction (0..1)
BEAM_OTHER_LOW = -0.5  # the other wrist must be below this

# Barrier
BARRIER_MIN_Y = -0.9
BARRIER_MAX_Y = 0.35
BARRIER_FORWARD = 0.35  # both wrists at least this far in front of the shoulders
BARRIER_MAX_SEP = 2.2

# Shatter
SHATTER_RAISE = 0.45  # both wrists this far above the nose; hands resting on the head do not count
SHATTER_LOW = -0.3  # then both below this height
SHATTER_WINDOW_MS = 400  # within this time: a slow lowering does not count
