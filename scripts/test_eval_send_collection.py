"""Tests for eval_send_collection.py's parts that don't need anything running.

    python -m unittest discover -s scripts
"""
import json
import unittest

from eval_send_collection import (
    COUNTS,
    as_added,
    as_text,
    collection_rows,
    parse_args,
    percentile,
    report,
    summary,
    torn,
)


def row(row_id, colour="#000000", group=None):
    return {"id": row_id, "colour": colour, "groupId": group}


class CollectionRows(unittest.TestCase):
    def test_has_what_was_asked_for_with_every_group_filled(self):
        rows = collection_rows(100)
        self.assertEqual((100, COUNTS), (len(rows["annotations"]), len(rows["cellCounts"])))
        self.assertTrue(all(g["annotationIds"] for g in rows["groups"]))
        self.assertEqual("LineString", json.loads(rows["annotations"][0]["geoJson"])["geometry"]["type"])


class AsAdded(unittest.TestCase):
    def test_everything_gets_a_new_id_and_keeps_its_group(self):
        rows = {"annotations": [row("a", group="g"), row("b")], "cellCounts": [row("c")], "groups": [{"id": "g", "name": "Tumour"}, {"id": "h", "name": "Empty"}]}
        added = as_added(rows)
        ids = [r["id"] for r in added["annotations"] + added["cellCounts"]]
        self.assertEqual(3, len(set(ids) - {"a", "b", "c"}))
        self.assertEqual([{"name": "Tumour", "annotationIds": [ids[0]]}], added["groups"])


class Checks(unittest.TestCase):
    def test_the_same_rows_in_another_order_are_the_same(self):
        self.assertEqual(as_text({"annotations": [row("a"), row("b")], "cellCounts": []}), as_text({"annotations": [row("b"), row("a")], "cellCounts": []}))
        self.assertNotEqual(as_text({"annotations": [row("a")], "cellCounts": []}), as_text({"annotations": [row("a", "#FFFFFF")], "cellCounts": []}))

    def test_a_pair_that_differs_is_two_moments(self):
        rows = {"annotations": [row("a", "#1"), row("b", "#1"), row("c", "#1"), row("d", "#2")]}
        self.assertEqual(1, torn(rows, [("a", "b"), ("c", "d")]))


class Results(unittest.TestCase):
    def test_percentile_stays_in_range(self):
        self.assertEqual(95, percentile(range(100), 0.95))
        self.assertEqual(7, percentile([7], 0.95))

    def test_reports_the_median_and_all_the_bytes(self):
        step = lambda ms: {k: {"ms": ms, "bytes": 1_000_000} for k in ("send", "open", "add")}
        steps = summary([step(1), step(9), step(2)])
        self.assertEqual((2, 9), (steps["send"]["ms"], steps["send"]["slowest"]))
        editing = {"editors": 6, "way": "copy", "edits": 3, "median": 1, "p95": 2, "slowest": 3, "sent": 4, "torn": 0, "changed": 0}
        text = report([{"annotations": 1000, "way": "copy", "steps": steps}], [editing])
        self.assertIn("| 1,000 | copy | 2ms | 2ms | 2ms | 3.00MB |", text)
        self.assertIn("| 6 | copy | 3 | 1ms | 2ms | 3ms | 4 | 0 | 0 |", text)

    def test_runs_both_ways_unless_told(self):
        self.assertEqual(["copy", "reference"], parse_args([]).ways)
        self.assertEqual(["reference"], parse_args(["--ways", "reference"]).ways)
