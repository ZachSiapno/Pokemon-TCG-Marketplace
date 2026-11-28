-- The purpose behind this table:
-- It gives every card a "tier" (common, uncommon, rare, ultra or legendary) based on its rarity.
-- Packs roll for a TIER first, then pick a random card in that tier, because TCGdex has
-- over 40 different rarity names and rolling odds for each one would be a mess.
--
-- Run it with:   npm run setupTiers
-- Run it AGAIN after every importCards run, so new cards get their tier.
-- (It is safe to run as many times as you like.)

-- 1. The column. Cards start as 'common' until the UPDATE below sorts them.
ALTER TABLE cards ADD COLUMN IF NOT EXISTS tier TEXT NOT NULL DEFAULT 'common';

-- 2. Sort every card by its rarity name.
--    Any rarity name not listed here (or a card with no rarity) ends up in the last line, 'common',
--    so a new rarity name from TCGdex can never leave cards that no pack can pick.
UPDATE cards SET tier = CASE
    WHEN rarity IN ('Uncommon', 'Two Diamond') THEN 'uncommon'

    WHEN rarity IN ('Rare', 'Rare Holo', 'Holo Rare', 'Three Diamond', 'Promo',
                    'Classic Collection', 'ACE SPEC Rare') THEN 'rare'

    WHEN rarity IN ('Ultra Rare', 'Holo Rare V', 'Holo Rare VMAX', 'Holo Rare VSTAR',
                    'Double rare', 'Illustration rare', 'Shiny rare', 'Four Diamond',
                    'One Star', 'One Shiny', 'Rare Holo LV.X', 'Rare PRIME', 'LEGEND',
                    'Radiant Rare', 'Amazing Rare', 'Pikachu Rare', 'Full Art Trainer',
                    'Black White Rare', 'RGB Rare', 'Futuristic Rare') THEN 'ultra'

    WHEN rarity IN ('Secret Rare', 'Special illustration rare', 'Hyper rare',
                    'Mega Hyper Rare', 'Mega Attack Rare', 'Shiny Ultra Rare',
                    'Shiny rare V', 'Shiny rare VMAX', 'Two Star', 'Three Star',
                    'Two Shiny', 'Crown') THEN 'legendary'

    ELSE 'common'   -- Common, One Diamond, None, and anything not listed above
END;

-- 3. Makes "pick a random card of this tier from this set" fast
CREATE INDEX IF NOT EXISTS cards_set_tier_index ON cards (set_id, tier);
