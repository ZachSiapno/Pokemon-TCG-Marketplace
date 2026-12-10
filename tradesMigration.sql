-- tradesMigration.sql
-- For a database that was created BEFORE the exact-card trades were added.
-- Adds the new trade columns to posts and creates the trade_rejections table.
-- Safe to run more than once. Run it with:  npm run setupTrades

ALTER TABLE posts ADD COLUMN IF NOT EXISTS offer_card_id TEXT REFERENCES cards(id);
ALTER TABLE posts ADD COLUMN IF NOT EXISTS want_card_id TEXT REFERENCES cards(id);
ALTER TABLE posts ADD COLUMN IF NOT EXISTS accepted_by INT REFERENCES users(id);
ALTER TABLE posts ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMP;

CREATE TABLE IF NOT EXISTS trade_rejections (
  post_id INT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id),
  PRIMARY KEY (post_id, user_id)
);
