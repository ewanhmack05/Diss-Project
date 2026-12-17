"""Tests for the tile maths in time_tiles.py. Run from the repo root:

    python -m unittest discover -s scripts
"""
import unittest

from time_tiles import SCREEN_TILES, busiest, screen, top_level


class TopLevel(unittest.TestCase):
    def test_one_tile_is_zero(self):
        self.assertEqual(0, top_level(256, 100, 256))

    def test_slide_003(self):
        # 101832 x 219976 needs 860 tiles down, so 10 halvings.
        self.assertEqual(10, top_level(101832, 219976, 256))


class Screen(unittest.TestCase):
    def test_a_screenful_at_full_resolution_around_the_centre(self):
        tiles = screen(101832, 219976, 256, (3, 6))
        self.assertEqual(SCREEN_TILES[0] * SCREEN_TILES[1], len(set(tiles)))
        self.assertEqual({10}, {z for z, _, _ in tiles})
        self.assertIn((10, 3 * 64 + 32, 6 * 64 + 32), tiles)

    def test_stays_on_the_slide_at_the_edges(self):
        for centre in ((0, 0), (6, 13)):
            tiles = screen(101832, 219976, 256, centre)
            self.assertTrue(all(0 <= x < 398 and 0 <= y < 860 for _, x, y in tiles), centre)
            self.assertEqual(40, len(set(tiles)))


class Busiest(unittest.TestCase):
    def test_biggest_first(self):
        self.assertEqual([(1, 0), (0, 1)], busiest({(0, 0): 500, (1, 0): 9000, (0, 1): 4000}, 2))


if __name__ == "__main__":
    unittest.main()
