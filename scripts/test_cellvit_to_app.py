import io
import json
import unittest

from cellvit_to_app import convert


def to_app(features, dx, dy, run=None, tolerance=0):
    """Runs the streamed converter and reads its output back."""
    out = io.StringIO()
    convert(json.dumps(features, indent=1), out, dx, dy, run, tolerance)
    return json.loads(out.getvalue())

DETECTIONS = [
    {
        "type": "Feature",
        "geometry": {"type": "MultiPoint", "coordinates": [[8586.8, 1313.2], [10.0, 20.0]]},
        "properties": {"objectType": "annotation", "classification": {"name": "Mitotic", "color": [92, 20, 186]}},
    }
]


class ToApp(unittest.TestCase):
    def test_shifts_points_by_the_bounds_origin(self):
        out = to_app(DETECTIONS, 9153, 102664)
        self.assertEqual(out["type"], "FeatureCollection")
        self.assertEqual(out["features"][0]["geometry"]["coordinates"], [[17739.8, 103977.2], [9163.0, 102684.0]])

    def test_keeps_the_class_and_colour(self):
        self.assertEqual(to_app(DETECTIONS, 1, 1)["features"][0]["properties"], DETECTIONS[0]["properties"])

    def test_shifts_every_ring_of_a_multipolygon(self):
        cells = [{"type": "Feature", "geometry": {"type": "MultiPolygon", "coordinates": [[[[0, 0], [2, 0], [2, 2], [0, 0]]]]}, "properties": {}}]
        ring = to_app(cells, 10, 100)["features"][0]["geometry"]["coordinates"][0][0]
        self.assertEqual(ring, [[10, 100], [12, 100], [12, 102], [10, 100]])

    def test_leaves_the_input_alone(self):
        to_app(DETECTIONS, 5, 5)
        self.assertEqual(DETECTIONS[0]["geometry"]["coordinates"][1], [10.0, 20.0])

    def test_reads_a_feature_collection_too(self):
        out = to_app({"type": "FeatureCollection", "features": DETECTIONS}, 0, 0)
        self.assertEqual(len(out["features"]), 1)

    def test_keeps_a_feature_with_no_geometry(self):
        self.assertIsNone(to_app([{"type": "Feature", "geometry": None, "properties": {}}], 1, 1)["features"][0]["geometry"])

    def test_refuses_something_that_is_not_features(self):
        with self.assertRaises(ValueError):
            to_app({"type": "Point", "coordinates": [0, 0]}, 0, 0)



TRACED = [[x, 0] for x in range(11)] + [[10, 10], [0, 10], [0, 0]]


class Simplify(unittest.TestCase):
    def test_outlines_are_simplified_and_stay_closed(self):
        cells = [{"type": "Feature", "geometry": {"type": "MultiPolygon", "coordinates": [[TRACED]]}, "properties": {}}]
        ring = to_app(cells, 1, 2, tolerance=1.0)["features"][0]["geometry"]["coordinates"][0][0]
        self.assertEqual(ring, [[1, 2], [11, 2], [11, 12], [1, 12], [1, 2]])

    def test_no_tolerance_and_points_are_left_alone(self):
        cells = [{"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [TRACED]}, "properties": {}}]
        self.assertEqual(len(to_app(cells, 0, 0)["features"][0]["geometry"]["coordinates"][0]), len(TRACED))
        self.assertEqual(to_app(DETECTIONS, 0, 0, tolerance=5.0)["features"][0]["geometry"], DETECTIONS[0]["geometry"])


class Convert(unittest.TestCase):
    def test_output_is_compact_and_counts_outlines(self):
        cells = [{"type": "Feature", "id": "a", "geometry": {"type": "MultiPolygon", "coordinates": [[TRACED], [TRACED]]},
                  "properties": {"classification": {"name": "Mitotic"}}}]
        out = io.StringIO()
        self.assertEqual(convert(json.dumps(cells + DETECTIONS), out, 3, 4, {"runId": "r1"}, 1.0), (2, 4))
        self.assertNotIn(" ", out.getvalue().replace("Mitotic", ""))
        back = json.loads(out.getvalue())
        self.assertEqual((back["run"], back["features"][0]["id"]), ({"runId": "r1"}, "a"))

    def test_a_geometry_after_its_properties_and_a_null_one_between(self):
        text = json.dumps([
            {"type": "Feature", "properties": {"n": 1}, "geometry": {"coordinates": [[1, 2]], "type": "MultiPoint"}},
            {"type": "Feature", "geometry": None, "properties": {"n": 2}},
            {"type": "Feature", "properties": {"n": 3}, "geometry": {"type": "MultiPoint", "coordinates": [[5, 6]]}},
        ])
        out = io.StringIO()
        self.assertEqual(convert(text, out, 10, 20), (3, 2))
        back = json.loads(out.getvalue())["features"]
        self.assertEqual([f["properties"]["n"] for f in back], [1, 2, 3])
        self.assertEqual((back[0]["geometry"]["coordinates"], back[1]["geometry"], back[2]["geometry"]["coordinates"]),
                         ([[11, 22]], None, [[15, 26]]))


class RunMemberTests(unittest.TestCase):
    def test_run_details_ride_along_on_the_collection(self):
        from cellvit_to_app import run_member
        run = run_member(["runId=0b6c-1", "model=CellViT++ SAM-H x40", "classifier=midog", "startedAt=1797600000000", "area=[1,2,3,4,5,6]"])
        self.assertEqual(run, {"runId": "0b6c-1", "model": "CellViT++ SAM-H x40", "classifier": "midog", "startedAt": 1797600000000,
                               "area": [1, 2, 3, 4, 5, 6]})
        self.assertEqual(to_app([], 0, 0, run)["run"], run)
        self.assertNotIn("run", to_app([], 0, 0, {}))

if __name__ == "__main__":
    unittest.main()
