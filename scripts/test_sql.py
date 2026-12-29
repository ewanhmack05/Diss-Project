"""Tests that sql/reset_all.sql empties every table there is.

    python -m unittest discover -s scripts
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class ResetAll(unittest.TestCase):
    def test_lists_every_table_in_the_schema(self):
        snapshot = (ROOT / "annotation-store/Migrations/AnnotationDbContextModelSnapshot.cs").read_text(encoding="utf-8")
        schema = {(owner or "public", table) for table, owner in re.findall(r'ToTable\("(\w+)"(?:, "(\w+)")?', snapshot)}
        sql = (ROOT / "scripts/sql/reset_all.sql").read_text(encoding="utf-8")
        truncated = sql[sql.index("TRUNCATE"):]
        listed = {(owner or "public", table) for owner, table in re.findall(r'(?:(\w+)\.)?"(\w+)"', truncated)}
        self.assertGreater(len(schema), 10)
        self.assertEqual(schema, listed)


if __name__ == "__main__":
    unittest.main()
