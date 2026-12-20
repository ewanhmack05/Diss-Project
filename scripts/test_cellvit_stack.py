import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent / "cellvit"))

import live_relay  # noqa: E402
import stack  # noqa: E402


class StackTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.folder = Path(self.dir.name)
        # 5 and 4 patches, two at a time: 3 batches then 2.
        (self.folder / "stack.json").write_text(json.dumps({
            "runId": "stack", "slideId": "liver", "sections": [{"name": "a", "patches": 5}, {"name": "b", "patches": 4}]}))

    def tearDown(self):
        self.dir.cleanup()

    def section(self, name, total, indexes, failed=False, cells=10, finished_at=100):
        lines = [{"type": "start", "runId": name, "slideId": "liver", "totalBatches": total, "classifier": "lizard", "startedAt": 1}]
        lines += [{"type": "batch", "runId": name, "index": i, "cells": [], "detectedAt": 5} for i in indexes]
        lines.append({"type": "finish", "runId": name, "finishedAt": finished_at, "failed": failed, "cells": cells})
        self.write(name, lines)

    def write(self, name, lines):
        (self.folder / name).mkdir()
        (self.folder / name / "live.ndjson").write_text("".join(json.dumps(line) + "\n" for line in lines))

    def merged(self):
        return [json.loads(line) for line in live_relay.stack_lines(str(self.folder), 1)]

    def test_sections_become_one_run_with_the_slice_on_each_batch(self):
        self.section("a", 3, [2, 0, 1], cells=10, finished_at=100)
        self.section("b", 2, [0, 1], cells=7, finished_at=200)

        start, *batches, finish = self.merged()

        self.assertEqual((start["runId"], start["totalBatches"], start["slices"], start["classifier"]), ("stack", 5, 2, "lizard"))
        self.assertEqual([(b["index"], b["slice"], b["runId"]) for b in batches],
                         [(2, 0, "stack"), (0, 0, "stack"), (1, 0, "stack"), (3, 1, "stack"), (4, 1, "stack")])
        self.assertEqual(finish, {"type": "finish", "runId": "stack", "finishedAt": 200, "failed": False, "cells": 17})

    def test_a_section_that_never_started_doesnt_stop_the_rest(self):
        self.write("a", [{"type": "finish", "finishedAt": 0, "failed": True, "cells": None}])
        self.section("b", 2, [1])

        start, batch, finish = self.merged()

        self.assertEqual(start["totalBatches"], 5)
        self.assertEqual((batch["index"], batch["slice"]), (4, 1))
        self.assertTrue(finish["failed"])
        self.assertIsNone(finish["cells"])

    def test_sections_are_listed_by_their_order_like_the_tiler(self):
        (self.folder / "registration.json").write_text(json.dumps({
            "canvas": {"mpp": 0.46}, "sections": [{"order": 10, "file": "c.tif"}, {"order": 2, "file": "b.tif"}]}))
        self.assertEqual(stack.sections(self.folder), (0.46, ["b.tif", "c.tif"]))


if __name__ == "__main__":
    unittest.main()
