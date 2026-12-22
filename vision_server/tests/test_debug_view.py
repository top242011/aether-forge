import numpy as np
from synth import BEAM, REST, Run, frame

from aether_vision import debug_view


def test_overlay_draws_without_touching_the_camera_image():
    run = Run().hold(REST).move(BEAM).hold(BEAM)
    image = np.zeros((480, 640, 3), np.uint8)
    out = debug_view.draw(image, frame(BEAM, 0), run.last, run.engine.values, 30.0)
    assert out.shape == image.shape and out.any()
    assert not image.any()
