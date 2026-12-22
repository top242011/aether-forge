import statistics

from aether_vision.filters import OneEuro


def test_removes_jitter_when_still():
    f = OneEuro()
    out = [f((1.0 + (0.05 if i % 2 else -0.05), 0.0, 0.0), i * 33)[0] for i in range(120)]
    assert statistics.pstdev(out[30:]) < 0.02


def test_follows_fast_movement():
    f = OneEuro()
    f((0.0,), 0)
    out = [f((2.0,), i * 33)[0] for i in range(1, 7)]
    assert out == sorted(out)
    assert out[-1] > 1.8


def test_repeated_timestamp_is_safe():
    f = OneEuro()
    f((0.0,), 5)
    assert 0 <= f((1.0,), 5)[0] <= 1
