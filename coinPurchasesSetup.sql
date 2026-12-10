-- coinPurchasesSetup.sql
-- One row for every successful coin purchase made with Stripe.
-- Run it once with:  npm run setupCoins

CREATE TABLE IF NOT EXISTS coin_purchases (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  -- Stripe's id for the checkout (looks like cs_test_a1b2c3...).
  -- UNIQUE is the safety net: the same payment can never be saved (and paid out) twice.
  stripe_session_id TEXT NOT NULL UNIQUE,
  coins INT NOT NULL,
  amount_cents INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS coin_purchases_user_index ON coin_purchases (user_id);
