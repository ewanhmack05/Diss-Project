"""Writes CellViT++ batches to a file as each one finishes, for live detection.

CellViT++ imports this when CELLVIT_LIVE_FILE is set (detect.sh sets it), and
live_relay.py posts each line to the hub. The lines are the bodies in
docs/live-detection.md plus a "type" field.

    python live_output.py close FILE    marks a run that stopped early as failed
"""

import json
import os
import sys
import time
import uuid
from pathlib import Path


def now_ms():
    return int(time.time() * 1000)


def hex_colour(rgb):
    return "#{:02X}{:02X}{:02X}".format(*rgb[:3])


# Pixels an outline may move when simplified. CellViT++ traces nuclei pixel
# by pixel, ~35 points each; at 1 px (~0.25 um) they're ~9, and a whole slide
# of outlines fits in the browser.
TOLERANCE = 1.0


def simplify(points, tolerance=TOLERANCE):
    """Ramer-Douglas-Peucker on an open ring of [x, y] points. Keeps at least 3."""
    if len(points) <= 3 or tolerance <= 0:
        return points
    ring = list(points) + [points[0]]
    keep = [False] * len(ring)
    keep[0] = keep[-1] = True
    limit = tolerance * tolerance
    stack = [(0, len(ring) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = ring[a], ring[b]
        dx, dy = bx - ax, by - ay
        length = dx * dx + dy * dy
        far, far_d = -1, limit
        for i in range(a + 1, b):
            px, py = ring[i]
            if length == 0:
                d = (px - ax) ** 2 + (py - ay) ** 2
            else:
                cross = dx * (py - ay) - dy * (px - ax)
                d = cross * cross / length
            if d > far_d:
                far, far_d = i, d
        if far >= 0:
            keep[far] = True
            stack += [(a, far), (far, b)]
    kept = [p for p, k in zip(ring[:-1], keep[:-1]) if k]
    return kept if len(kept) >= 3 else points


def cell_array(contour, class_index, dx, dy, scale):
    """[classIndex, x0, y0, ...] in the tiler's frame, simplified. Drops a closing point that repeats the first."""
    points = [list(p) for p in contour]
    if len(points) > 1 and points[0] == points[-1]:
        points = points[:-1]
    # The same rounding CellViT++ uses when it rescales contours. int() as
    # contours can hold numpy ints, which json can't write.
    points = [[int(round(x * scale)) + dx, int(round(y * scale)) + dy] for x, y in points]
    flat = [class_index]
    for x, y in simplify(points):
        flat += [x, y]
    return flat


class LiveOutput:
    def __init__(self, path, slide_id, total_batches, label_map, colours, model, classifier,
                 offset=(0, 0), scale=1.0, run_id=None, area=None):
        self.path = Path(path)
        self.run_id = run_id or str(uuid.uuid4())
        self.dx, self.dy = offset
        self.scale = scale
        types = sorted(label_map)
        self.index_of = {t: i for i, t in enumerate(types)}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._file = self.path.open("w", encoding="utf-8")
        self._write({
            "type": "start",
            "runId": self.run_id,
            "slideId": slide_id,
            "totalBatches": total_batches,
            "model": model,
            "classifier": classifier,
            "classes": [{"name": label_map[t], "colour": hex_colour(colours[t])} for t in types],
            "startedAt": now_ms(),
            **({"area": area} if area else {}),
        })

    @classmethod
    def from_env(cls, total_batches, label_map, colours, scale=1.0):
        """One writer if detect.sh asked for live output, else None."""
        path = os.environ.get("CELLVIT_LIVE_FILE")
        if not path:
            return None
        dx, dy = (int(v) for v in os.environ.get("CELLVIT_LIVE_OFFSET", "0,0").split(","))
        return cls(path, os.environ["CELLVIT_LIVE_SLIDE"], total_batches, label_map, colours,
                   os.environ.get("CELLVIT_LIVE_MODEL", "CellViT++"), os.environ.get("CELLVIT_LIVE_CLASSIFIER", "unknown"),
                   (dx, dy), scale, os.environ.get("CELLVIT_RUN_ID"), json.loads(os.environ.get("CELLVIT_AREA") or "null"))

    def batch(self, index, cells):
        """cells: CellViT++'s cell dicts for one batch, each with "contour" and "type"."""
        self._write({
            "type": "batch",
            "runId": self.run_id,
            "index": index,
            "cells": [cell_array(c["contour"], self.index_of[c["type"]], self.dx, self.dy, self.scale)
                      for c in cells if len(c["contour"]) >= 3],
            "detectedAt": now_ms(),
        })

    def finish(self, cells=None, failed=False):
        self._write({"type": "finish", "runId": self.run_id, "finishedAt": now_ms(), "failed": failed, "cells": cells})
        self._file.close()

    def _write(self, line):
        self._file.write(json.dumps(line, separators=(",", ":")) + "\n")
        # Flushed per line so the relay sees each batch as soon as it's written.
        self._file.flush()


def close(path):
    """Adds a failed finish to a run that stopped before writing its own. True if it did."""
    path = Path(path)
    if not path.exists():
        return False
    lines = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip().endswith("}")]
    if not lines or lines[-1]["type"] == "finish":
        return False
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"type": "finish", "runId": lines[0]["runId"], "finishedAt": now_ms(), "failed": True, "cells": None}) + "\n")
    return True


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] != "close":
        sys.exit(__doc__)
    print("marked as failed" if close(sys.argv[2]) else "already finished", file=sys.stderr)
