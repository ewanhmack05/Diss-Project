"""The part of a slide an area run covers.

CellViT++ imports this when detect.sh is given an AREA. The area is a flat
list, [x0, y0, x1, y1, ...], in level-0 pixels of the slide as the tiler
serves it, like everything in docs/live-detection.md.
"""

import json
import math
import os

# How detect_cells.py exits when there's nothing to run on, so the runner can say so.
NO_TISSUE = 3


class Area:
    def __init__(self, flat, offset=(0, 0), scale=1.0):
        """offset and scale are LiveOutput's: CellViT++ works from the corner of
        the slide's bounds, in pixels of the size it resampled to."""
        dx, dy = offset
        self.ring = [((x - dx) / scale, (y - dy) / scale) for x, y in zip(flat[::2], flat[1::2])]

    @classmethod
    def from_env(cls, scale=1.0):
        """The area detect.sh was given, else None."""
        area = os.environ.get("CELLVIT_AREA")
        if not area:
            return None
        return cls(json.loads(area), [int(v) for v in os.environ.get("CELLVIT_LIVE_OFFSET", "0,0").split(",")], scale)

    def _edges(self):
        return zip(self.ring, self.ring[1:] + self.ring[:1])

    def contains(self, x, y):
        inside = False
        for (ax, ay), (bx, by) in self._edges():
            if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
                inside = not inside
        return inside

    def touches(self, left, top, right, bottom):
        """True if any of the box is in the area. Otherwise every edge misses
        the box and the area isn't around it."""
        return self.contains(left, top) or any(_crosses(a, b, left, top, right, bottom) for a, b in self._edges())

    def patches(self, coords, size, overlap):
        """The (row, col, ...) patches that touch the area. Patch positions are
        as in CellViT++'s postprocessing_cupy.py."""
        def origin(i):
            return i * size - (i + 0.5) * overlap

        return [c for c in coords
                if self.touches(origin(c[1]), origin(c[0]), origin(c[1]) + size, origin(c[0]) + size)]


def _crosses(a, b, left, top, right, bottom):
    """True if the line from a to b is anywhere in the box (Liang-Barsky clipping)."""
    start, end = 0.0, 1.0
    dx, dy = b[0] - a[0], b[1] - a[1]
    for step, room in ((-dx, a[0] - left), (dx, right - a[0]), (-dy, a[1] - top), (dy, bottom - a[1])):
        if math.isclose(step, 0, abs_tol=1e-12):
            if room < 0:
                return False
        elif step < 0:
            start = max(start, room / step)
        else:
            end = min(end, room / step)
    return start <= end
