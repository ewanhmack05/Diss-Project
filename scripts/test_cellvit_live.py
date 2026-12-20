import json
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent / "cellvit"))

import live_output  # noqa: E402
import live_relay  # noqa: E402

LABELS = {0: "Hard-Negative", 1: "Mitotic"}
COLOURS = {0: [255, 0, 0], 1: [92, 20, 186]}
SQUARE = [[10, 20], [14, 20], [14, 24], [10, 24]]


def read(path):
    return [json.loads(line) for line in Path(path).read_text().splitlines()]


class LiveOutputTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = Path(self.dir.name) / "run" / "live.ndjson"

    def tearDown(self):
        self.dir.cleanup()

    def writer(self, **kwargs):
        return live_output.LiveOutput(self.path, "003", 2, LABELS, COLOURS, "CellViT++ SAM-H x40", "midog", **kwargs)

    def test_a_run_is_a_start_its_batches_and_a_finish(self):
        out = self.writer(offset=(100, 1000))
        out.batch(1, [{"contour": SQUARE + [SQUARE[0]], "type": 1}, {"contour": [[0, 0], [1, 1]], "type": 0}])
        out.finish(cells=1)

        start, batch, finish = read(self.path)
        self.assertEqual(start["type"], "start")
        self.assertEqual((start["slideId"], start["totalBatches"], start["model"], start["classifier"]),
                         ("003", 2, "CellViT++ SAM-H x40", "midog"))
        self.assertEqual(start["classes"], [{"name": "Hard-Negative", "colour": "#FF0000"},
                                            {"name": "Mitotic", "colour": "#5C14BA"}])
        # Shifted by the bounds, closing point dropped, the two-point "cell" left out.
        self.assertEqual(batch["cells"], [[1, 110, 1020, 114, 1020, 114, 1024, 110, 1024]])
        self.assertEqual((batch["index"], batch["runId"]), (1, start["runId"]))
        self.assertIsInstance(batch["detectedAt"], int)
        self.assertEqual((finish["type"], finish["failed"], finish["cells"]), ("finish", False, 1))

    def test_rescaled_contours_round_like_cellvit(self):
        self.assertEqual(live_output.cell_array([[10, 10], [11, 10], [11, 11]], 0, 5, 0, 1.07),
                         [0, 16, 11, 17, 11, 17, 12])

    def test_numpy_style_points_are_written_as_plain_ints(self):
        class FakeInt(int):
            pass
        flat = live_output.cell_array([[FakeInt(1), FakeInt(2)], [3, 4], [5, 6]], 0, 0, 0, 1)
        self.assertTrue(all(type(v) is int for v in flat))

    def test_simplify_drops_points_within_tolerance_and_keeps_corners(self):
        # A 10 px square traced pixel by pixel along its top edge.
        traced = [[x, 0] for x in range(11)] + [[10, 10], [0, 10]]
        self.assertEqual(live_output.simplify(traced, 1.0), [[0, 0], [10, 0], [10, 10], [0, 10]])

    def test_simplify_keeps_a_step_bigger_than_tolerance(self):
        stepped = [[0, 0], [5, 0], [5, 3], [10, 3], [10, 10], [0, 10]]
        self.assertEqual(live_output.simplify(stepped, 1.0), stepped)

    def test_simplify_never_goes_below_a_triangle(self):
        line = [[0, 0], [1, 0], [2, 0], [3, 0]]
        self.assertEqual(len(live_output.simplify(line, 1.0)), 4)
        self.assertEqual(live_output.simplify(line[:3], 5.0), line[:3])

    def test_live_cells_are_simplified(self):
        traced = [[x, 0] for x in range(11)] + [[10, 10], [0, 10]]
        self.assertEqual(live_output.cell_array(traced, 0, 0, 0, 1), [0, 0, 0, 10, 0, 10, 10, 0, 10])

    def test_close_marks_a_run_that_stopped_early_as_failed_once(self):
        out = self.writer()
        out.batch(0, [{"contour": SQUARE, "type": 0}])
        out._file.close()

        self.assertTrue(live_output.close(self.path))
        self.assertFalse(live_output.close(self.path))
        finish = read(self.path)[-1]
        self.assertEqual((finish["type"], finish["failed"], finish["runId"]), ("finish", True, read(self.path)[0]["runId"]))

    def test_close_leaves_a_finished_run_and_a_missing_file_alone(self):
        self.assertFalse(live_output.close(self.path))
        out = self.writer()
        out.finish()
        self.assertFalse(live_output.close(self.path))
        self.assertEqual(len(read(self.path)), 2)

    def test_from_env_is_off_without_a_file(self):
        import os
        os.environ.pop("CELLVIT_LIVE_FILE", None)
        self.assertIsNone(live_output.LiveOutput.from_env(1, LABELS, COLOURS))

    def test_an_area_run_says_its_area_under_the_id_it_was_given(self):
        import os
        area = [10, 10, 20, 10, 20, 20]
        env = {"CELLVIT_LIVE_FILE": str(self.path), "CELLVIT_LIVE_SLIDE": "003", "CELLVIT_LIVE_MODEL": "m",
               "CELLVIT_LIVE_CLASSIFIER": "lizard", "CELLVIT_RUN_ID": "job-1", "CELLVIT_AREA": json.dumps(area)}
        with mock.patch.dict(os.environ, env):
            live_output.LiveOutput.from_env(1, LABELS, COLOURS).finish()
        start = read(self.path)[0]
        self.assertEqual((start["runId"], start["area"]), ("job-1", area))
        # A whole slide's run leaves it out.
        with mock.patch.dict(os.environ, {**env, "CELLVIT_AREA": ""}):
            live_output.LiveOutput.from_env(1, LABELS, COLOURS).finish()
        self.assertNotIn("area", read(self.path)[0])


class FakeHub(BaseHTTPRequestHandler):
    """Records what's posted. answers maps a path to the statuses to give it, in turn."""
    requests = []
    answers = {}

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        type(self).requests.append((self.path, self.headers["X-Detection-Key"], body))
        queue = type(self).answers.get(self.path)
        status = queue.pop(0) if queue else 204
        self.send_response(status)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, *args):
        pass


class RelayTests(unittest.TestCase):
    def setUp(self):
        FakeHub.requests, FakeHub.answers = [], {}
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), FakeHub)
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        self.hub = live_relay.Hub(f"http://127.0.0.1:{self.server.server_port}", "secret", sleep=lambda _: None)
        self.out = open(Path(tempfile.gettempdir()) / "relay-test.log", "w")

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.out.close()

    def lines(self, *bodies):
        return [json.dumps(b) + "\n" for b in bodies]

    START = {"type": "start", "runId": "r1", "slideId": "003", "totalBatches": 2}

    def test_each_line_goes_to_its_endpoint_with_the_key(self):
        sent = live_relay.relay(self.lines(
            self.START,
            {"type": "batch", "runId": "r1", "index": 0, "cells": [], "detectedAt": 1},
            {"type": "finish", "runId": "r1", "finishedAt": 2, "failed": False, "cells": 0},
            {"type": "batch", "runId": "r1", "index": 1, "cells": [], "detectedAt": 3},
        ), self.hub, out=self.out)

        self.assertEqual(sent, 1)
        paths = [p for p, _, _ in FakeHub.requests]
        # Stops at the finish, so the stray batch after it isn't sent.
        self.assertEqual(paths, ["/detections/runs", "/detections/runs/r1/batches", "/detections/runs/r1/finish"])
        self.assertTrue(all(key == "secret" for _, key, _ in FakeHub.requests))
        start, batch, finish = (body for _, _, body in FakeHub.requests)
        self.assertNotIn("type", start)
        self.assertEqual(start["runId"], "r1")
        self.assertNotIn("runId", batch)
        self.assertIsInstance(batch["sentAt"], int)
        self.assertEqual(finish, {"finishedAt": 2, "failed": False, "cells": 0})

    def test_a_hub_that_forgot_the_run_gets_it_started_again(self):
        FakeHub.answers = {"/detections/runs/r1/batches": [404]}
        sent = live_relay.relay(self.lines(
            self.START, {"type": "batch", "runId": "r1", "index": 0, "cells": [], "detectedAt": 1},
        ), self.hub, out=self.out)

        self.assertEqual(sent, 1)
        self.assertEqual([p for p, _, _ in FakeHub.requests],
                         ["/detections/runs", "/detections/runs/r1/batches", "/detections/runs", "/detections/runs/r1/batches"])

    def test_server_errors_are_retried_and_refusals_are_not(self):
        FakeHub.answers = {"/detections/runs": [503, 502], "/detections/runs/r1/batches": [400]}
        sent = live_relay.relay(self.lines(
            self.START, {"type": "batch", "runId": "r1", "index": 0, "cells": [], "detectedAt": 1},
        ), self.hub, out=self.out)

        self.assertEqual(sent, 0)
        self.assertEqual([p for p, _, _ in FakeHub.requests].count("/detections/runs"), 3)
        self.assertEqual([p for p, _, _ in FakeHub.requests].count("/detections/runs/r1/batches"), 1)

    def test_an_unreachable_hub_is_waited_for(self):
        real = live_relay.urllib.request.urlopen
        refusals = [live_relay.urllib.error.URLError("refused")] * 3

        def urlopen(request, timeout):
            if refusals:
                raise refusals.pop()
            return real(request, timeout=timeout)

        waits = []
        live_relay.urllib.request.urlopen = urlopen
        try:
            hub = live_relay.Hub(self.hub.url, "secret", sleep=waits.append)
            self.assertEqual(hub.post("/detections/runs", {}), 204)
        finally:
            live_relay.urllib.request.urlopen = real
        self.assertEqual(waits, [0.5, 1, 2])


class TailTests(unittest.TestCase):
    def test_lines_are_read_as_they_are_written_and_never_half(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "live.ndjson"

            def write():
                time.sleep(0.05)
                with path.open("w") as f:
                    f.write('{"a": 1}\n{"b"')
                    f.flush()
                    time.sleep(0.05)
                    f.write(': 2}\n')
                    f.flush()

            threading.Thread(target=write, daemon=True).start()
            got = live_relay.lines(str(path), wait_seconds=5, poll=0.01)
            self.assertEqual([next(got), next(got)], ['{"a": 1}\n', '{"b": 2}\n'])
            got.close()

    def test_a_file_that_never_appears_is_an_error(self):
        with self.assertRaises(FileNotFoundError):
            next(live_relay.lines("/nowhere/live.ndjson", wait_seconds=0.05, poll=0.01))


if __name__ == "__main__":
    unittest.main()
