import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class PeopleMigrationTest(unittest.TestCase):
    def test_existing_database_migration_preserves_legacy_rows(self):
        db = sqlite3.connect(":memory:")
        db.execute("PRAGMA foreign_keys = ON")
        db.executescript("""
            CREATE TABLE gifts (
              id TEXT PRIMARY KEY, name TEXT NOT NULL, product_url TEXT NOT NULL,
              image_url TEXT, price INTEGER, priority TEXT NOT NULL DEFAULT 'Normal',
              notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE claims (
              item_id TEXT PRIMARY KEY REFERENCES gifts(id) ON DELETE CASCADE,
              buyer_name TEXT NOT NULL DEFAULT '', receipt TEXT NOT NULL UNIQUE,
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            INSERT INTO gifts(id,name,product_url) VALUES('legacy-gift','Legacy gift','https://shop.example/gift');
            INSERT INTO claims(item_id,buyer_name,receipt) VALUES('legacy-gift','Buyer','legacy-receipt');
        """)

        db.executescript((ROOT / "migrations/0001_people.sql").read_text())

        self.assertEqual(
            db.execute("SELECT id,name,person_id FROM gifts").fetchall(),
            [("legacy-gift", "Legacy gift", None)],
        )
        self.assertEqual(
            db.execute("SELECT item_id,buyer_name,receipt FROM claims").fetchall(),
            [("legacy-gift", "Buyer", "legacy-receipt")],
        )
        db.execute(
            "INSERT INTO people(id,name,edit_key_hash,share_key_hash) VALUES(?,?,?,?)",
            ("person-id", "Alex", "edit-hash", "share-hash"),
        )
        db.execute(
            "INSERT INTO gifts(id,person_id,name,product_url) VALUES(?,?,?,?)",
            ("person-gift", "person-id", "Person gift", "https://shop.example/person"),
        )
        self.assertEqual(
            db.execute("SELECT person_id FROM gifts WHERE id='person-gift'").fetchone(),
            ("person-id",),
        )

    def test_fresh_schema_includes_person_owned_gifts(self):
        db = sqlite3.connect(":memory:")
        db.execute("PRAGMA foreign_keys = ON")
        db.executescript((ROOT / "schema.sql").read_text())
        columns = {row[1] for row in db.execute("PRAGMA table_info(gifts)")}
        self.assertIn("person_id", columns)
        self.assertIsNotNone(db.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='people'"
        ).fetchone())


if __name__ == "__main__":
    unittest.main()
