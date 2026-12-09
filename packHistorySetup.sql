-- packHistorySetup.sql
-- Saves every pack a player opens, so the profile's Display tab can show a pack history.
-- Run it once with:  npm run setupHistory

-- One row for each pack that was bought
CREATE TABLE IF NOT EXISTS pack_openings (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  set_id TEXT NOT NULL,
  pack_type VARCHAR(20) NOT NULL,
  price INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- One row for each card that came out of a pack (5 rows for each opening).
-- "position" is the card's place in the pack (0 is the first card).
CREATE TABLE IF NOT EXISTS pack_opening_cards (
  id SERIAL PRIMARY KEY,
  opening_id INT NOT NULL REFERENCES pack_openings(id),
  card_id TEXT NOT NULL REFERENCES cards(id),
  position INT NOT NULL
);

CREATE INDEX IF NOT EXISTS pack_openings_user_index ON pack_openings (user_id);
CREATE INDEX IF NOT EXISTS pack_opening_cards_opening_index ON pack_opening_cards (opening_id);
