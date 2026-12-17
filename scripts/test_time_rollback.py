"""Tests for time_rollback.py's parts that don't need anything running.

    python -m unittest discover -s scripts
"""
import io
import json
import urllib.error
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest import mock

import time_rollback

from time_rollback import (
    batches,
    compare,
    parse_args,
    recolour_body,
    report,
    rollback_rows,
    shape,
    unique_colour,
)


class Shape(unittest.TestCase):
    def test_is_a_real_sized_freehand_line(self):
        feature = json.loads(shape(3))
        self.assertEqual("LineString", feature["geometry"]["type"])
        self.assertEqual(120, len(feature["geometry"]["coordinates"]))

    def test_differs_by_row(self):
        self.assertNotEqual(shape(1), shape(2))


class Batches(unittest.TestCase):
    def test_keeps_to_the_stores_limit(self):
        self.assertEqual([[1, 2], [3, 4], [5]], batches([1, 2, 3, 4, 5], 2))
        self.assertEqual([20_000, 1], [len(b) for b in batches(list(range(20_001)))])

    def test_nothing_is_nothing(self):
        self.assertEqual([], batches([]))


class Bodies(unittest.TestCase):
    def test_recolour_says_which_rows_and_what_colour(self):
        self.assertEqual({"collectionId": "c", "ids": ["a"], "colour": "#000000"}, recolour_body("c", ["a"], "#000000"))


class UniqueColour(unittest.TestCase):
    def test_never_repeats_and_is_a_real_colour(self):
        colours = [unique_colour(step) for step in range(50)]
        self.assertEqual(50, len(set(colours)))
        self.assertRegex(colours[49], "^#[0-9A-F]{6}$")


class Compare(unittest.TestCase):
    def test_takes_the_median_each_way(self):
        result = compare({"entries": 30_000, "ms": [100, 300, 200]}, {"entries": 5000, "ms": [50, 10, 40]})
        self.assertEqual((200, 40), (result["from_now_ms"], result["from_snapshot_ms"]))
        self.assertEqual((30_000, 5000), (result["from_now_entries"], result["from_snapshot_entries"]))
        self.assertEqual(5, result["times_faster"])

    def test_a_snapshot_time_of_nothing_doesnt_divide_by_it(self):
        self.assertIsNone(compare({"entries": 1, "ms": [5]}, {"entries": 0, "ms": [0]})["times_faster"])


class RollbackRows(unittest.TestCase):
    def test_median_and_range_for_each_size_and_kind(self):
        rows = rollback_rows({(1000, "delete"): [30, 10, 20], (1, "recolour"): [5]})
        self.assertEqual({"rows": 1000, "what": "delete", "ms": 20, "fastest": 10, "slowest": 30, "runs": 3}, rows[0])
        self.assertEqual((5, 5, 5, 1), (rows[1]["ms"], rows[1]["fastest"], rows[1]["slowest"], rows[1]["runs"]))


class RollbackRowsEmpty(unittest.TestCase):
    def test_a_size_with_nothing_timed_is_left_out(self):
        self.assertEqual([1], [r["rows"] for r in rollback_rows({(1, "delete"): [5], (20_000, "delete"): []})])


class Report(unittest.TestCase):
    def test_reads_both_ways_and_each_rollback(self):
        text = report({"from_now_ms": 812.4, "from_now_entries": 30_000, "from_snapshot_ms": 95.1, "from_snapshot_entries": 5000},
                      [{"rows": 1000, "what": "delete", "ms": 420.0, "fastest": 400.0, "slowest": 500.0, "runs": 3}])
        self.assertIn("812 ms, undoing 30,000 entries", text)
        self.assertIn("95 ms, undoing 5,000 entries", text)
        self.assertIn("1,000  delete", text)
        self.assertIn("420 ms", text)

    def test_says_where_it_stopped(self):
        text = report({"from_now_ms": 1, "from_now_entries": 1, "from_snapshot_ms": 1, "from_snapshot_entries": 1}, [],
                      {"rows": 20_000, "what": "delete", "status": 500, "after_ms": 30_412.0})
        self.assertIn("20,000  delete    failed with 500 after 30412 ms", text)


class FailedRollback(unittest.TestCase):
    def test_a_refused_rollback_says_how_long_it_took(self):
        store = time_rollback.Store("http://store", lambda: "token")
        refused = urllib.error.HTTPError("http://store", 500, "", {}, io.BytesIO(b""))
        with mock.patch("time_rollback.urllib.request.urlopen", side_effect=refused):
            with self.assertRaises(time_rollback.RollbackFailed) as raised:
                store.rollback("cs")
        self.assertEqual(500, raised.exception.args[0]["status"])


class Args(unittest.TestCase):
    def test_defaults_to_a_small_run_on_the_store(self):
        args = parse_args([])
        self.assertEqual(("http://localhost:5252", 5000, [1, 1000, 5000]), (args.store, args.rows, args.sizes))


class SignIn(unittest.TestCase):
    def test_signs_in_again_before_the_token_runs_out(self):
        logins = []
        store = time_rollback.Store("http://store", lambda: logins.append(1) or f"token{len(logins)}")
        response = mock.MagicMock()
        response.__enter__.return_value.read.return_value = b""
        with mock.patch("time_rollback.urllib.request.urlopen", return_value=response) as urlopen:
            store.call("GET", "/x")
            self.assertEqual(1, len(logins))
            store.signed_in -= time_rollback.REFRESH_AFTER + 1
            store.call("GET", "/x")
        self.assertEqual(2, len(logins))
        self.assertEqual("Bearer token2", urlopen.call_args[0][0].get_header("Authorization"))

    def test_threads_share_one_sign_in(self):
        logins = []
        store = time_rollback.Store("http://store", lambda: logins.append(1) or "token")
        store.signed_in -= time_rollback.REFRESH_AFTER + 1
        response = mock.MagicMock()
        response.__enter__.return_value.read.return_value = b""
        with mock.patch("time_rollback.urllib.request.urlopen", return_value=response):
            with ThreadPoolExecutor(16) as pool:
                list(pool.map(lambda _: store.call("GET", "/x"), range(64)))
        self.assertEqual(2, len(logins))


if __name__ == "__main__":
    unittest.main()
