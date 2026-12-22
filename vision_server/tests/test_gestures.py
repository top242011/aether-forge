import itertools
import math
from dataclasses import replace

import pytest
from synth import (
    BARRIER, BEAM, BOW_ARM, DRAW, FIST, LOOSE, OPEN, RAISED, REST, SLAMMED, SNAPPED,
    Person, Run, Side, frame, mirror, wave,
)

from aether_vision import config as cfg
from aether_vision import frames
from aether_vision.gestures import Engine


def full_draw(run, draw=DRAW):
    return run.hold(REST).move(draw).hold(draw, 20)


@pytest.mark.parametrize("hand", [lambda p: p, mirror], ids=["bow in left hand", "bow in right hand"])
@pytest.mark.parametrize("release", [LOOSE, SNAPPED], ids=["open", "snap back"])
def test_bow(hand, release):
    run = full_draw(Run(), hand(DRAW))
    assert run.last["spell_pose"] == "BOW_DRAWING"
    assert run.casts == []
    charge, aim = run.last["charge"], run.last["aim_dir"]
    assert 0.6 < charge <= 1
    assert aim[2] < -0.9
    run.move(hand(release), 3).hold(hand(release), 30)
    assert run.casts == ["BOW_RELEASE"]
    cast = next(m for m in run.messages if m["cast_trigger"])
    assert cast["charge"] == pytest.approx(charge, abs=0.1)
    assert cast["aim_dir"] == pytest.approx(aim, abs=0.05)
    assert run.poses == ["IDLE", "BOW_DRAWING", "BOW_RELEASE", "IDLE"]  # no beam from the bow arm
    assert all(m["charge"] == 0 for m in run.messages if m["spell_pose"] == "IDLE")


def test_charge_follows_the_draw_distance():
    short = replace(DRAW, left=replace(BOW_ARM, wrist=(-0.55, 0.1, -1.0)))
    assert 0 < full_draw(Run(), short).last["charge"] < full_draw(Run()).last["charge"]


@pytest.mark.parametrize("end", [REST, replace(DRAW, right=REST.right)], ids=["both arms", "draw hand only"])
def test_lowering_the_bow_casts_nothing(end):
    for frames_taken in (4, 8, 20, 45):
        run = full_draw(Run()).move(end, frames_taken).hold(end, 30)
        assert run.casts == [], frames_taken


def test_no_release_without_a_draw():
    assert Run().hold(REST).move(LOOSE, 3).hold(SNAPPED).casts == []


@pytest.mark.parametrize("hand", [lambda p: p, mirror], ids=["right", "left"])
def test_beam_casts_once_while_held(hand):
    run = Run().hold(REST).move(hand(BEAM)).hold(hand(BEAM), 90)
    assert run.casts == ["ZOLTRAAK_BEAM"]
    assert run.last["spell_pose"] == "ZOLTRAAK_BEAM"
    assert run.last["aim_dir"][2] < -0.9
    assert run.move(REST).hold(REST).last["spell_pose"] == "IDLE"


def test_beam_needs_an_open_palm():
    for side in (replace(BEAM.right, openness=FIST), replace(BEAM.right, facing=False)):
        assert Run().hold(replace(REST, right=side), 30).casts == []


def test_barrier_casts_once_and_lasts_while_held():
    run = Run().hold(REST).move(BARRIER).hold(BARRIER, 90)
    assert run.casts == ["BARRIER_SHIELD"]
    assert run.last["spell_pose"] == "BARRIER_SHIELD"
    assert run.move(REST).hold(REST).last["spell_pose"] == "IDLE"


@pytest.mark.parametrize("frames_taken", [3, 6, 9])
def test_shatter(frames_taken):
    run = Run().hold(REST).move(RAISED).hold(RAISED)
    assert run.casts == []
    run.move(SLAMMED, frames_taken).hold(SLAMMED, 30)
    assert run.casts == ["EARTH_SHATTER"]
    assert run.last["spell_pose"] == "IDLE"


def test_slow_lowering_is_not_a_slam():
    assert Run().hold(REST).move(RAISED, 20).hold(RAISED).move(REST, 45).hold(REST).casts == []


def test_hold_loss_and_cooldown():
    run = Run().hold(BEAM, cfg.HOLD_FRAMES - 1)
    assert run.casts == []
    assert run.hold(BEAM, 1).casts == ["ZOLTRAAK_BEAM"]
    run.hold(REST, 2)  # a short gap is forgiven
    assert run.hold(BEAM, 10).casts == ["ZOLTRAAK_BEAM"]
    run.hold(REST, 20).hold(BEAM, 10)
    assert run.casts == ["ZOLTRAAK_BEAM"] * 2
    times = [m["t_ms"] for m in run.messages if m["cast_trigger"]]
    assert times[1] - times[0] >= cfg.COOLDOWN_MS


def side(x, y, z, **kw):
    return Side((x, y, z), **{"bent": True, **kw})


IDLE_POSTURES = {
    "scratch head": replace(REST, right=side(0.25, 1.0, 0.0)),
    "both hands on head": Person(side(-0.3, 1.0, 0.0), side(0.3, 1.0, 0.0)),
    "crossed arms": Person(side(0.35, -0.5, -0.3), side(-0.35, -0.45, -0.35)),
    "crossed, palms out": Person(side(0.4, -0.3, -0.6), side(-0.4, -0.3, -0.6)),
    "drinking": replace(REST, right=side(0.1, 0.45, -0.45, openness=FIST)),
    "drinking, two hands": Person(side(-0.15, 0.4, -0.45, facing=False), side(0.15, 0.4, -0.45, facing=False)),
    "phone to ear": replace(REST, left=side(-0.35, 0.6, 0.0)),
    "chin on hand": replace(REST, right=side(0.05, 0.3, -0.4, openness=FIST)),
    "typing": Person(side(-0.4, -0.8, -0.7, facing=False), side(0.4, -0.8, -0.7, facing=False)),
    "reach for mouse": replace(REST, right=Side((0.6, -0.9, -1.2), facing=False)),
    "hands on hips": Person(side(-0.6, -1.1, 0.0), side(0.6, -1.1, 0.0)),
    "arms out sideways": Person(Side((-1.9, 0.0, 0.0)), Side((1.9, 0.0, 0.0))),
}


@pytest.mark.parametrize("posture", IDLE_POSTURES.values(), ids=IDLE_POSTURES.keys())
def test_idle_movements_do_not_cast(posture):
    run = Run()
    for _ in range(3):
        run.hold(REST).move(posture, 8).hold(posture, 30).move(REST, 8)
    assert run.casts == []
    assert set(run.poses) == {"IDLE"}


@pytest.mark.parametrize("frames_taken", [3, 6, 12])
def test_moving_between_idle_postures_does_not_cast(frames_taken):
    postures = {**IDLE_POSTURES, "rest": REST}
    for (a, start), (b, end) in itertools.permutations(postures.items(), 2):
        run = Run().hold(start, 20).move(end, frames_taken).hold(end, 20)
        assert run.casts == [], f"{a} -> {b}"


def test_waving_does_not_cast():
    run = Run().hold(REST)
    wave(run)
    assert run.casts == []


def test_tremor_around_a_held_pose_casts_once():
    run = Run()
    for i in range(120):
        jitter = 0.04 * math.sin(i * 2.1)
        run.hold(replace(BEAM, right=replace(BEAM.right, wrist=(0.55 + jitter, jitter, -1.55))), 1)
    assert run.casts == ["ZOLTRAAK_BEAM"]


def test_lost_hands():
    blind = Person(replace(BARRIER.left, openness=None), BARRIER.right)
    assert Run().hold(blind, 30).casts == []
    run = Run().hold(BARRIER)
    run.hold(blind, cfg.LOSS_FRAMES - 1)
    assert run.last["spell_pose"] == "BARRIER_SHIELD"
    assert run.hold(blind, 2).last["spell_pose"] == "IDLE"


def test_bow_works_when_the_draw_hand_is_never_detected():
    def unseen(p):
        return replace(p, right=replace(p.right, openness=None))

    run = full_draw(Run(), unseen(DRAW)).move(unseen(SNAPPED), 3).hold(unseen(SNAPPED))
    assert run.casts == ["BOW_RELEASE"]


def test_invisible_wrist_is_null():
    f = frame(REST, 0)
    f.pose[16] = (*f.pose[16][:3], 0.1)
    message = Engine().step(f)
    assert message["tracking"]
    assert message["hand_pos"]["right"] is None
    assert message["hand_pos"]["left"] is not None


def test_axes_and_mirroring():
    """MediaPipe sees the player's right hand on the image's left; moving it right must raise x."""
    xs = []
    for x in (0.2, 1.2):
        run = Run().hold(replace(REST, right=Side((x, 0.5, -0.8))))
        xs.append(run.last["hand_pos"]["right"])
    assert xs[0] == pytest.approx([0.2, 0.5, -0.8], abs=1e-3)
    assert xs[1][0] > xs[0][0]
    # Raw MediaPipe values: further left in the image, above (negative y), nearer the camera (negative z).
    f = frame(REST, 0)
    f.pose[16] = (-0.5, -0.2, -0.3, 0.9)
    assert all(a * b > 0 for a, b in zip(Engine().step(f)["hand_pos"]["right"], (1, 1, -1)))


@pytest.mark.parametrize("scale", [0.12, 0.38, 1.5], ids=["far", "normal", "near"])
def test_scale_and_position_do_not_matter(scale):
    run = Run(scale=scale, offset=(0.4, -0.2, 1.0))
    run.hold(REST).move(BEAM).hold(BEAM).move(REST).hold(REST)
    full_draw(run).move(LOOSE, 3).hold(LOOSE)
    assert run.casts == ["ZOLTRAAK_BEAM", "BOW_RELEASE"]
    assert run.messages[0]["hand_pos"]["left"] == pytest.approx([-0.65, -1.5, 0.0], abs=1e-3)


def bad_frames():
    def edit(change):
        f = frame(BEAM, 0)
        change(f)
        return f

    nan, inf = float("nan"), float("inf")

    def fill(indices, value):
        return lambda f: [f.pose.__setitem__(i, value) for i in indices]

    return {
        "no person": frames.Frame(0),
        "nan": edit(fill(range(33), (nan, nan, nan, nan))),
        "inf shoulders": edit(fill((11, 12), (inf, 0, 0, 1))),
        "huge": edit(fill((11,), (1e308, 0, 0, 1))),
        "zero shoulder width": edit(fill((11, 12), (0.1, 0.1, 0.1, 1))),
        "hidden shoulder": edit(fill((11,), (0.2, 0, 0, 0.1))),
        "short": edit(lambda f: f.pose.clear()),
    }


@pytest.mark.parametrize("bad", bad_frames().values(), ids=bad_frames().keys())
def test_unusable_input_means_no_tracking(bad):
    message = Engine().step(bad)
    assert message["tracking"] is False
    assert message["spell_pose"] == "IDLE" and message["charge"] == 0 and not message["cast_trigger"]
    assert message["hand_pos"] == {"left": None, "right": None}


def test_degenerate_limbs_and_hands_never_give_non_finite_numbers():
    run = Run()
    for i, point in enumerate(((0.0, 0.0, 0.0), (float("nan"),) * 3, (float("inf"), 0.0, 0.0))):
        f = frame(BARRIER, i * 33)
        for joint in (0, 13, 14, 15, 16):
            f.pose[joint] = (*point, 1.0)
        for hand in f.hands:
            hand.points = [point] * 21
        run.feed(f)
    for message in run.messages:
        numbers = [message["charge"], *message["aim_dir"]]
        numbers += [n for p in message["hand_pos"].values() if p for n in p]
        assert all(math.isfinite(n) for n in numbers)


def test_tracking_loss_ends_the_pose_after_the_grace_frames():
    run = Run().hold(BARRIER).empty(cfg.LOSS_FRAMES - 1)
    assert run.last["tracking"] and run.last["spell_pose"] == "BARRIER_SHIELD"
    run.hold(BARRIER, 3)
    assert run.casts == ["BARRIER_SHIELD"]  # a flicker does not cast again
    run.empty(cfg.LOSS_FRAMES)
    assert not run.last["tracking"] and run.last["spell_pose"] == "IDLE"


def test_recording_round_trip():
    f = frame(BEAM, 123)
    loaded = frames.load(frames.dump(f))
    assert Engine().step(loaded) == Engine().step(f)
