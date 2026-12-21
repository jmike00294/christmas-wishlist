import tomllib
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class WranglerPreviewConfigTest(unittest.TestCase):
    def test_preview_db_is_separate_and_production_binding_is_unchanged(self):
        config = tomllib.loads((ROOT / "wrangler.toml").read_text())
        production = config["d1_databases"]
        preview = config["previews"]["d1_databases"]

        self.assertEqual(len(production), 1)
        self.assertEqual(production[0]["binding"], "DB")
        self.assertEqual(production[0]["database_name"], "christmas-wishlist")
        self.assertEqual(production[0]["database_id"], "74803620-1b06-4a8c-b625-b73968c49502")
        self.assertEqual(len(preview), 1)
        self.assertEqual(preview[0]["binding"], "DB")
        self.assertEqual(preview[0]["database_name"], "christmas-wishlist-preview")
        self.assertEqual(preview[0]["database_id"], "a493d952-b71a-4ee9-8726-2695df3e5581")
        self.assertNotEqual(production[0]["database_id"], preview[0]["database_id"])


if __name__ == "__main__":
    unittest.main()
