"""One Euro filter (Casiez et al. 2012) over a 3D point."""

import math

from . import config


def _alpha(cutoff, dt):
    return 1.0 / (1.0 + 1.0 / (2.0 * math.pi * cutoff * dt))


class OneEuro:
    def __init__(self, min_cutoff=config.MIN_CUTOFF, beta=config.BETA, d_cutoff=config.D_CUTOFF):
        self.min_cutoff, self.beta, self.d_cutoff = min_cutoff, beta, d_cutoff
        self.t_ms = None

    def __call__(self, point, t_ms):
        if self.t_ms is None:
            self.x, self.dx, self.t_ms = list(point), [0.0] * len(point), t_ms
            return tuple(self.x)
        dt = max(t_ms - self.t_ms, 1) / 1000.0
        self.t_ms = t_ms
        for i, value in enumerate(point):
            a = _alpha(self.d_cutoff, dt)
            self.dx[i] += a * ((value - self.x[i]) / dt - self.dx[i])
            a = _alpha(self.min_cutoff + self.beta * abs(self.dx[i]), dt)
            self.x[i] += a * (value - self.x[i])
        return tuple(self.x)
