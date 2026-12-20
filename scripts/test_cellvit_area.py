import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent / "cellvit"))

import area  # noqa: E402
import runner  # noqa: E402

SQUARE = [1000, 1000, 2000, 1000, 2000, 2000, 1000, 2000]


class AreaTests(unittest.TestCase):
    def test_contains_follows_the_shape_not_its_box(self):
        triangle = area.Area([0, 0, 100, 0, 0, 100])
        self.assertTrue(triangle.contains(20, 20))
        self.assertFalse(triangle.contains(80, 80))

    def test_it_is_moved_and_scaled_to_cellvits_pixels(self):
        a = area.Area(SQUARE, offset=(1000, 500), scale=2)
        self.assertTrue(a.contains(1, 251))
        self.assertTrue(a.contains(499, 749))
        self.assertFalse(a.contains(501, 749))

    def test_touches_a_box_it_crosses_holds_or_is_inside(self):
        a = area.Area(SQUARE)
        self.assertTrue(a.touches(1900, 1900, 2900, 2900))  # a corner in
        self.assertTrue(a.touches(1400, 0, 1500, 5000))  # right through, no corner of either in the other
        self.assertTrue(a.touches(1400, 1400, 1500, 1500))  # the box inside the area
        self.assertTrue(a.touches(0, 0, 5000, 5000))  # the area inside the box
        self.assertFalse(a.touches(2100, 1000, 3000, 2000))

    def test_a_diagonal_edge_passing_the_corner_of_a_box_misses_it(self):
        a = area.Area([0, 0, 100, 0, 0, 100])
        self.assertFalse(a.touches(60, 60, 200, 200))
        self.assertTrue(a.touches(45, 45, 200, 200))

    def test_patches_are_where_cellvit_puts_them(self):
        # 1024 px patches 64 over each other: patch n starts at 960n - 32.
        grid = [(row, col, 0.0) for row in range(4) for col in range(4)]
        self.assertEqual(area.Area([940, 10, 950, 10, 950, 20, 940, 20]).patches(grid, 1024, 64), [(0, 0, 0.0), (0, 1, 0.0)])
        # x is the column and y the row.
        self.assertEqual(area.Area([2500, 10, 2510, 10, 2510, 20, 2500, 20]).patches(grid, 1024, 64), [(0, 2, 0.0)])

    def test_from_env_is_none_without_an_area(self):
        with mock.patch.dict(os.environ, {"CELLVIT_AREA": ""}):
            self.assertIsNone(area.Area.from_env())
        with mock.patch.dict(os.environ, {"CELLVIT_AREA": "[10,10,20,10,20,20]", "CELLVIT_LIVE_OFFSET": "10,10"}):
            self.assertTrue(area.Area.from_env().contains(9, 5))


class FakeHub:
    def __init__(self, replies=()):
        self.replies = list(replies)
        self.posts = []
        self.finish = 204

    def post(self, path, body):
        self.posts.append((path, body))
        if path.endswith("/finish"):
            return self.finish, None
        reply = self.replies.pop(0) if self.replies else {"start": None, "cancel": False}
        if isinstance(reply, Exception):
            raise reply
        return reply if isinstance(reply, tuple) else (200, reply)


class FakeJob:
    def __init__(self, job):
        self.id = job["id"]
        self.done = False
        self.why = None
        self.stops = 0

    def ended(self):
        return self.done

    def error(self):
        return self.why

    def stop(self):
        self.stops += 1


class RunnerTests(unittest.TestCase):
    JOB = {"id": "job-1", "slideId": "003", "classifier": "lizard", "area": SQUARE}

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.slides = Path(self.dir.name)
        (self.slides / "003.mrxs").touch()
        (self.slides / "003").mkdir()
        self.started = []

    def runner(self, *replies):
        def start(job, slide):
            self.started.append((job["id"], slide.name))
            return FakeJob(job)
        self.hub = FakeHub(replies)
        self.said = []
        return runner.Runner(self.hub, self.slides, start, self.said.append)

    def ends(self):
        return [(path.split("/")[-2], body["error"]) for path, body in self.hub.posts if path.endswith("/finish")]

    def test_a_job_runs_and_its_end_is_told_before_asking_for_more(self):
        r = self.runner({"start": self.JOB, "cancel": False})
        r.step()
        self.assertEqual(self.started, [("job-1", "003.mrxs")])
        r.step()
        self.assertEqual(self.hub.posts[-1][1]["running"], "job-1")
        r.job.done = True
        r.step()
        self.assertEqual([p for p, _ in self.hub.posts[-2:]], ["/detections/jobs/job-1/finish", "/detections/runner"])
        self.assertIsNone(self.hub.posts[-1][1]["running"])
        self.assertEqual(self.ends(), [("job-1", None)])

    def test_a_cancelled_job_is_stopped(self):
        r = self.runner({"start": self.JOB, "cancel": False}, {"start": None, "cancel": True})
        r.step()
        r.step()
        self.assertEqual(r.job.stops, 1)

    def test_a_slide_or_model_it_doesnt_have_is_refused(self):
        for wrong in ({"slideId": "../003"}, {"slideId": "004"}, {"classifier": "lizard; rm -rf /"}):
            with self.subTest(wrong):
                r = self.runner({"start": {**self.JOB, **wrong}, "cancel": False})
                r.step()
                r.step()
                self.assertEqual(self.started, [])
                self.assertEqual(len(self.ends()), 1)
                self.assertIn("doesn't have", self.ends()[0][1])

    def test_an_end_the_hub_missed_is_told_again(self):
        r = self.runner({"start": self.JOB, "cancel": False})
        r.step()
        r.job.done, r.job.why = True, "Detection failed"
        self.hub.finish = 503
        r.step()
        self.hub.finish = 204
        r.step()
        self.assertEqual(self.ends(), [("job-1", "Detection failed")] * 2)
        self.assertEqual(r.ended, [])

    def test_an_unreachable_hub_is_said_once_and_a_run_carries_on(self):
        r = self.runner({"start": self.JOB, "cancel": False}, OSError("refused"), OSError("refused"))
        for _ in range(4):
            r.step()
        self.assertEqual(sum("can't reach" in s for s in self.said), 1)
        self.assertEqual(r.job.id, "job-1")

    def test_a_wrong_key_says_what_to_check(self):
        r = self.runner((401, None))
        r.step()
        self.assertIn("IngestKey", self.said[-1])

    def test_the_command_passes_the_job_as_arguments(self):
        args = runner.command({**self.JOB, "area": [1.4, 2, 3, 4, 5, 6.6]}, "C:/slides/003.mrxs", "/repo/detect.sh")
        self.assertIn("AREA=[1,2,3,4,5,7]", args)
        self.assertIn("RUN_ID=job-1", args)
        self.assertEqual(args[-3:], ["/repo/detect.sh", "C:/slides/003.mrxs", "lizard"])
        self.assertEqual(args[3], "-e")


class MainTests(unittest.TestCase):
    def test_a_progress_bar_doesnt_stop_it(self):
        code = """
import runner
runner.wsl_path = str
def step(self):
    self.out(chr(0x2588) * 3)
    raise KeyboardInterrupt
runner.Runner.step = step
runner.main([])
"""
        env = {**os.environ, "PYTHONIOENCODING": "cp1252", "CELLVIT_LIVE_KEY": "k"}
        done = subprocess.run([sys.executable, "-c", code], cwd=Path(runner.__file__).parent, env=env, capture_output=True, check=False)
        self.assertEqual(done.returncode, 0, done.stderr.decode())
        self.assertIn(chr(0x2588) * 3, done.stdout.decode("utf-8"))


class JobTests(unittest.TestCase):
    def finished(self, code):
        job = runner.Job({"id": "j"}, [sys.executable, "-c", code], lambda _: None)
        deadline = time.monotonic() + 20
        while not job.ended() and time.monotonic() < deadline:
            time.sleep(0.02)
        return job

    def test_it_knows_its_group_and_why_it_failed(self):
        job = self.finished("import sys; print('group 42'); print('10%\\r20%\\rOut of memory'); sys.exit(1)")
        self.assertEqual((job.group, job.error()), ("42", "Detection failed: Out of memory"))

    def test_the_relay_and_progress_bar_dont_hide_the_error(self):
        job = self.finished("import sys; print('IndexError: no'); print('100%|##| 2/2'); print('relay: finished'); sys.exit(1)")
        self.assertEqual(job.error(), "Detection failed: IndexError: no")

    def test_no_tissue_is_said_plainly(self):
        self.assertEqual(self.finished(f"raise SystemExit({area.NO_TISSUE})").error(), "There's no tissue in that area")

    def test_a_good_run_has_no_error(self):
        self.assertIsNone(self.finished("print('done')").error())


if __name__ == "__main__":
    unittest.main()
