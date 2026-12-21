ALTER TABLE gifts ADD COLUMN owner TEXT NOT NULL DEFAULT 'legacy';
CREATE INDEX gifts_by_owner ON gifts(owner,created_at);
CREATE TABLE list_accounts(uid TEXT PRIMARY KEY, owner TEXT UNIQUE NOT NULL, share TEXT UNIQUE NOT NULL);