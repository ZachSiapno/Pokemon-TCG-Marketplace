let express = require("express");
let axios = require("axios");
let { Pool } = require("pg");
// On your own computer the settings come from env.json. On Render there is no env.json (it is not in git),
// so we start with an empty object and read the settings from Render's environment variables instead.
let env = {};
try {
  env = require("./env.json");
} catch (err) {
  console.log("No env.json found, using environment variables");
}
/* New inputs added to use for authentication based on the class notes. https://www.cs.drexel.edu/~nkl43/cs375/readings/5a_auth/ */
let cookieParser = require("cookie-parser");
let argon2 = require("argon2");
let crypto = require("crypto");

/* Stripe (buying coins). The secret key comes from env.json, never from the code itself. */
let stripe = null;
let stripeSecretKey = env.stripeSecretKey || process.env.STRIPE_SECRET_KEY;
let stripeWebhookSecret = env.stripeWebhookSecret || process.env.STRIPE_WEBHOOK_SECRET;
if (stripeSecretKey) {
  stripe = require("stripe")(stripeSecretKey);
} else {
  // Without a key the rest of the site still works; only buying coins is turned off.
  console.log("No stripeSecretKey in env.json, so buying coins is turned off");
}

// Render gives us a PORT and needs us to listen on 0.0.0.0. On your own computer it stays localhost:3000.
let port = process.env.PORT || 3000;
let hostname = process.env.PORT ? "0.0.0.0" : "localhost";
let app = express();

//app.use(express.urlencoded({ extended: true }));
// Parse JSON bodies, EXCEPT for the Stripe webhook (it needs the raw, unparsed body to check its signature)
app.use((req, res, next) => {
  if (req.path === "/stripe/webhook") {
    next();
  } else {
    express.json()(req, res, next);
  }
});
app.use(cookieParser());   // lets us read cookies with req.cookies

app.use(express.static("public"));

// On Render the database is one address (DATABASE_URL). On your own computer it is the settings in env.json.
let poolSettings = env;
if (process.env.DATABASE_URL) {
  poolSettings = {
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }   // Render's database wants an encrypted connection
  };
}
let pool = new Pool(poolSettings);
pool.connect().then(() => {
  console.log("Connected to database");
});

/*
  SESSIONS: TOKENS AND COOKIES
*/

let tokens = {};

let tokenLifetime = 60 * 60 * 1000;

let cookieOptions = {
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.NODE_ENV == "production"
}

// Make a random 32 byte token; uses the exact line from https://www.cs.drexel.edu/~nkl43/cs375/readings/5a_auth/3_sessions/
function makeToken() {
  return crypto.randomBytes(32).toString("hex");
}

// Log a user in: make a token, save it, and put it in a cookie on the response
function startSession(res, userId) {
  let token = makeToken();
  tokens[token] = { userId: userId, createdAt: Date.now() };
  res.cookie("token", token, cookieOptions);
}


// Look up a token. Return the user's id, or null if the token is missing, fake or too old.
function getUserId(token) {
  if (token === undefined || !tokens.hasOwnProperty(token)) {
    return null;
  }

  // The cookie's own expiry can be edited by the user, so we check the age ourselves
  if (Date.now() - tokens[token].createdAt > tokenLifetime) {
    delete tokens[token];
    return null;
  }

  return tokens[token].userId;
}

// Middleware: put this before a route that needs a logged in user.
// If the user is not logged in, it sends 403 and the route never runs.
// If they are, it saves their id in req.userId and calls next() to continue to the route.
let authMiddleware = (req, res, next) => {
  let userId = getUserId(req.cookies.token);

  if (userId === null) {
    return res.status(403).send("Please log in first");
  }

  req.userId = userId;
  next();
};

// Every hour, a.k.a. when a user session expires, delete tokens that are too old.
setInterval(() => {
  for (let token in tokens) {
    if (Date.now() - tokens[token].createdAt > tokenLifetime) {
      delete tokens[token];
    }
  }
}, 60 * 60 * 1000);

/*
  SIGNUP AND LOGIN PAGES
*/

app.post("/signup", async (req, res) => {
  const { username, email, password, confirmPassword } = req.body || {};

// FUTURE NOTE CHECK FOR DUPLICATE ACCOUNTS NOT ADDED YET!!!!!!!!!
// FUTURE NOTE 2 ADD VALIDATION FOR EMAILS ETC
// ADD SESSION STORAGE WHEN SIMILAR TO LOGIN WHEN SIGNUP
  if (typeof username !== "string" || typeof password !== "string" ||
      username.length < 1 || username.length > 25 ||
      password.length < 1 || password.length > 100) {
    return res.status(400).send("Invalid username or password");
  }
  if (password !== confirmPassword) {
    console.log("Password does not match the confirmed password")
    return res.status(400).send("Passwords do not match");
  }

  // Before anything, we first check if the username is not already taken
  try {
    const existing = await pool.query(
      `SELECT id FROM users WHERE username = $1`,
      [username]
    );
    if (existing.rows.length > 0) {
      return res.status(400).send("That username is already taken");
    }

    const passwordHash = await argon2.hash(password);

    const created = await pool.query(
      `INSERT INTO users (username, email, password_hash) VALUES($1, $2, $3) RETURNING id, username`,
      [username, email, passwordHash]
    );
    console.log("Account created!");

    const user = created.rows[0];
    startSession(res, user.id);

    return res.status(201).json(user);
  } catch (err) {
    console.log(err);
    return res.status(500).send("Failed to create account");
  }
});


// POST /login
app.post("/login", async (req, res) => {
  const { username, password } = req.body || {};

  // FUTURE NOTE 2 ADD VALIDATION FOR LOGINS ETC
  if (typeof username !== "string" || typeof password !== "string") {
    return res.status(400).send("Invalid username or password");
  }

  const userData = await loginUser(username, password);

  try {
    if (!userData) { return res.status(401).send("Invalid username or password"); }

    // Logged in: make a token and send it as a cookie
    startSession(res, userData.id);

    return res.status(201).json(userData);
  } catch (err) {
    console.log(err);
    return res.status(500).send("Login failed");
  }
});


// POST /logout
app.post("/logout", (req, res) => {
  let token = req.cookies.token;

  if (token !== undefined) {
    delete tokens[token];
  }

  res.clearCookie("token", cookieOptions);
  res.json({ message: "Success" });
});

// GET /me
// This function the browser who is logged in, according to the token cookie.
// authMiddleware already made sure the user is logged in and saved their id in req.userId.
app.get("/me", authMiddleware, (req, res) => {
    pool.query("SELECT id, username, coins FROM users WHERE id = $1", [req.userId])
    .then((result) => {
      if (result.rows.length === 0) {
        return res.status(403).send("Please log in first");
      }
      res.json(result.rows[0]);
    })
    .catch((error) => {
      console.log(error);
      res.status(500).send("Could not load your account");
    });
});



async function loginUser(username, password) {
  try {
    // Find user by username only.
    const data = await pool.query(
      `SELECT id, username, password_hash
      FROM users 
      WHERE username=$1 
      LIMIT 1`,
      [username]
    )  

    if (data.rows.length === 0) {
      return null;
    }
    const userConfirmed = data.rows[0];

    const matches = await argon2.verify(userConfirmed.password_hash, password);
    if (!matches) {
      return null;
    }
    console.log("login confirmed");

    return {
        id: userConfirmed.id,
        username: userConfirmed.username,
    }
  } catch (err) {
    console.log(err);
  }
}

/*
  MARKETPLACE: SETS
*/

// TCGdex is the free Pokemon card database we get the sets from
// This is the base UrL we will use to access info.
let tcgdexUrl = "https://api.tcgdex.net/v2/en";



// Building the list of sets takes about 20 requests to TCGdex, so it is slow.
// After the first request finishes, the finished list is saved in this variable,
// and every later request from any visitor just gets the saved copy.
// The list stays the same until the server restarts.
let setsCache = null;

// GET /sets
// Return list of sets with information needed by the marketplace.
// Each set also says which series it is in (Base, Neo, Sword & Shield ...), so market.js can group them.
// Success: 200 and [{ id: "swsh3", name: "Darkness Ablaze", logo: "https://...webp", cardCount: 201, serieId: "swsh", serie: "Sword & Shield" }, ...]
// Failure: 500 and the text "Could not load the sets"
app.get("/sets", (req, res) => {
  if (setsCache) {
    return res.json(setsCache);
  }

  // TCGdex's list of sets doesn't say which series each set is in. Its list of series does:
  // asking for a single series (/series/swsh) gives that series' name and the sets inside it.
  // So first ask for the list of series, then ask for every series in it.
  axios.get(`${tcgdexUrl}/series`).then((response) => {
    let requests = response.data.map((serie) => {
      return axios.get(`${tcgdexUrl}/series/${encodeURIComponent(serie.id)}`);
    });

    // Promise.all sends all of those requests at the same time and waits until every one has answered.
    // The answers come back in the same order as the requests. If any one fails, it goes to the .catch below.
    return Promise.all(requests);
  }).then((responses) => {
    let sets = [];

    // one response per series, and each series has its own list of sets
    for (let response of responses) {
      let serie = response.data;

      for (let set of serie.sets || []) {
        let logo = null;
        if (set.logo) {
          logo = set.logo + ".webp";
        }

        let cardCount = 0;
        if (set.cardCount) {
          cardCount = set.cardCount.total;
        }

        // serieId and serie are what market.js uses to put the set under the right series heading.
        // The sets stay in TCGdex's order, which keeps the sets of a series next to each other.
        sets.push({
          id: set.id,
          name: set.name,
          logo: logo,
          cardCount: cardCount,
          serieId: serie.id,
          serie: serie.name
        });
      }
    }

    setsCache = sets;
    return res.json(sets);
  }).catch((err) => {
    // runs if the request failed or anything inside the .then threw an error
    console.log(err);
    return res.status(500).send("Could not load the sets");
  });
});

/*
  MARKETPLACE: THE SET PAGE
*/

// GET /set/:id (for example /set/swsh3)
// Sends back set.html. It's the same page for every set, set.js reads the id from the address.
app.get("/set/:id", (req, res) => {
  res.sendFile(__dirname + "/public/set.html");
});

// GET /sets/:id/cards
// Returns the cards the complete list of cards belonging to a specific set, with an
app.get("/sets/:id/cards", (req, res) => {
  let setId = req.params.id;

  // represents the text typed into the search box,
  let search = req.query.name
  // use empty string if there's nothing.
  if (!search) {
    search = "";
  }
  // lowecase it so stuff like "PIKACHU" and "pikachu" match the same cards
  search = search.toLowerCase()

  axios.get(`${tcgdexUrl}/sets/${encodeURIComponent(setId)}`).then((response) => {
    let set = response.data;
    let allCards = set.cards || [];

    let cards = allCards.filter((card) => {
      // a card with no name just never matches a search
      let cardName = card.name

      if (!cardName) {
        cardName = "";
      }
      cardName = cardName.toLowerCase();
      
      return cardName.includes(search);
    }).map((card) => {
      let image = null;
      if (card.image) {
        // the image is a base address; a size and file type are added so that we can get an actual picture
        image = card.image + "/low.webp";
      }

      return { id: card.id, localId: card.localId, name: card.name, image: image };
    });

    return res.json({ id: set.id, name: set.name, total: allCards.length, cards: cards });
  }).catch((err) => {
    // Case where there is no id with the tcg set like that.
    if (err.response && err.response.status === 404) {
      return res.status(404).send("Set not found");
    }

    console.log(err);
    return res.status(500).send("Could not load the cards");
  });
});

/*
  MARKETPLACE: How I want it to display a card's page
*/
// GET /card/:id (for example /card/swsh3-136)
// Sends back card.html. It's the same page for every card, card.js reads the id from the address.
app.get("/card/:id", (req, res) => {
  res.sendFile(__dirname + "/public/card.html");
});

// GET /cards/:id
// Returns the details of one card. Unlike the card list inside a set, one card from TCGdex has
// everything: rarity, hp, attacks and so on. TCGdex sends more than the page needs
// (like prices), so this builds a smaller object with only what card.js shows.

app.get("/cards/:id", (req, res) => {
  let cardId = req.params.id;

  axios.get(`${tcgdexUrl}/cards/${encodeURIComponent(cardId)}`).then((response) => {
    let card = response.data;

    // The set info inside a card doesn't say which series the set belongs to,
    // but the set's own page does (it has "serie": { id: "swsh", name: "Sword & Shield" }).
    // So this asks TCGdex for the set as well, and passes the card and the series name on together.
    if (!card.set || !card.set.id) {
      return { card: card, serie: null };
    }

    return axios.get(`${tcgdexUrl}/sets/${encodeURIComponent(card.set.id)}`).then((setResponse) => {
      let serie = null;
      if (setResponse.data.serie) {
        serie = setResponse.data.serie.name;
      }
      return { card: card, serie: serie };
    }).catch((err) => {
      // The series is one extra detail, not worth failing the whole card for.
      // The card is still sent, without a series.
      console.log(err);
      return { card: card, serie: null };
    });
  }).then((result) => {
    let card = result.card;

    // Trainer and Energy cards have no hp, types or attacks, so every list falls back to
    // an empty list and every single value falls back to null instead of crashing.
    let attacks = (card.attacks || []).map((attack) => {
      return {
        name: attack.name,
        cost: attack.cost || [],
        damage: attack.damage || null,
        effect: attack.effect || null
      };
    });

    let abilities = (card.abilities || []).map((ability) => {
      return { type: ability.type || null, name: ability.name, effect: ability.effect || null };
    });

    let image = null;
    if (card.image) {
      // the image is a base address, so add a size and file type. high is bigger than the low one on the set page
      image = card.image + "/high.webp";
    }

    // card.set is the set this card belongs to. cardCount.official is how many numbered cards it has.
    // serie is the series name we looked up above.
    let set = { id: null, name: null, official: null, serie: result.serie };
    if (card.set) {
      set.id = card.set.id;
      set.name = card.set.name;
      if (card.set.cardCount) {
        set.official = card.set.cardCount.official;
      }
    }

    return res.json({
      id: card.id,
      localId: card.localId,
      name: card.name,
      image: image,
      category: card.category || null,
      rarity: card.rarity || null,
      hp: card.hp || null,
      types: card.types || [],
      stage: card.stage || null,
      evolveFrom: card.evolveFrom || null,
      description: card.description || null,
      illustrator: card.illustrator || null,
      regulationMark: card.regulationMark || null,
      dexId: card.dexId || [],
      attacks: attacks,
      abilities: abilities,
      weaknesses: card.weaknesses || [],
      resistances: card.resistances || [],
      set: set
    });
  }).catch((err) => {
    // TCGdex answered 404 because there is no card with that id. That's not our server breaking
    if (err.response && err.response.status === 404) {
      return res.status(404).send("Card not found");
    }

    console.log(err);
    return res.status(500).send("Could not load the card");
  });
});

app.get("/profile/:username", async (req, res) => {
  const user = req.params.username;
  // Who is looking at this profile? This comes from the login cookie (null if nobody is logged in).
  // It used to come from the address (?viewerId=3), which anyone could change to be someone else.
  const viewerId = getUserId(req.cookies.token);

  try {
    const userData = await pool.query(
      `SELECT id, username
      FROM users
      WHERE username=$1
      `,
      [user]
    );

    if (userData.rows.length === 0) {
      return res.status(404).send("User not found");
    }

    const id = userData.rows[0].id;
    const username = userData.rows[0].username;

    let isFollowing = false;

    if (viewerId && viewerId !== id) {
      const checkFollowing = await pool.query(
        `SELECT 1
        FROM follows
        WHERE follower_id=$1
        AND following_id=$2
        `,
        [viewerId, id]
      );

      isFollowing = checkFollowing.rows.length > 0;
    }

    const followerData = await pool.query( // NUMBER OF FOLLOWERS
      `SELECT COUNT(*) AS follower_count
      FROM follows
      WHERE following_id=$1
      `,
      [id]
    );

    const followingData  = await pool.query( // NUMBER OF PEOPLE YOU'RE FOLLOWING
      `SELECT COUNT(*) AS following_count
      FROM follows
      WHERE follower_id=$1
      `,
      [id]
    );


    const followerCount = followerData.rows[0].follower_count;
    const followingCount = followingData.rows[0].following_count;

    res.status(200).json({
      id: id,
      username: username,
      followerCount: followerCount,
      followingCount: followingCount,
      isFollowing: isFollowing,
      loggedIn: viewerId !== null,     // profile.js only shows a Follow button to logged in visitors
      isMe: viewerId === id            // ... and never on their own profile
    });

  } catch (err) {
    console.log(err);
    return res.status(500).send("Server error");
  }
});

/*
  PACKS
*/

// The kinds of packs. Every pack has 5 cards.
// "odds" are the chances (in percent) for ONE card slot to be each tier.
// Each pack type's odds add up to 100. Change the numbers here to change the game.
let packTypes = {
  standard: {
    price: 50,
    cardCount: 5,
    odds: { common: 60, uncommon: 25, rare: 10, ultra: 4, legendary: 1 }
  },
  premium: {
    price: 150,
    cardCount: 5,
    odds: { common: 30, uncommon: 30, rare: 20, ultra: 15, legendary: 5 }
  }
};

// The tiers, from lowest to highest
let tierOrder = ["common", "uncommon", "rare", "ultra", "legendary"];

// A set needs at least this many cards before it can be sold as a pack.
// (Tiny sets like trainer kits would just give the same few cards again and again.)
let minCardsForPack = 20;


// Sets that are not real booster packs (promo collections and the like), so they cannot be bought.
// Any set whose id starts with "tk-" (trainer kits) is left out too. Add more ids here if you want.
let excludedSets = ["2021swsh", "basep", "bwp", "dpp", "hgssp", "mep", "np", "P-A", "smp", "svp", "swshp", "xyp", "sve"];

// true if this set may be sold as a pack
function canSellSet(setId) {
  if (setId.startsWith("tk-")) {
    return false;
  }
  return !excludedSets.includes(setId);
}
// Roll the dice for ONE card slot. Gives back "common", "uncommon", "rare", "ultra" or "legendary".
// Example with the standard odds: a roll under 60 is common, 60 to 84 is uncommon, and so on.
function rollTier(odds) {
  let roll = Math.random() * 100;   // a number from 0 up to (but not including) 100
  let total = 0;

  for (let tier of tierOrder) {
    total = total + odds[tier];
    if (roll < total) {
      return tier;
    }
  }

  return "common";   // only reached if the odds do not add up to 100
}

// Pick one random card from a set, in a tier.
// If the set has no card in that tier (older sets have no "legendary" cards, for example),
// try the tiers below it first, and then the tiers above it.
// "client" is the database connection that the buy route is using for its transaction.
async function pickCard(client, setId, tier) {
  let start = tierOrder.indexOf(tier);

  // The order to try: the rolled tier, then each lower tier, then each higher tier
  let tiersToTry = [];
  for (let i = start; i >= 0; i--) {
    tiersToTry.push(tierOrder[i]);
  }
  for (let i = start + 1; i < tierOrder.length; i++) {
    tiersToTry.push(tierOrder[i]);
  }

  for (let tryTier of tiersToTry) {
    let result = await client.query(
      `SELECT id, name, local_id, rarity, tier, image
      FROM cards
      WHERE set_id = $1 AND tier = $2
      ORDER BY RANDOM()
      LIMIT 1`,
      [setId, tryTier]
    );

    if (result.rows.length > 0) {
      return result.rows[0];
    }
  }

  return null;
}


// GET /packs
// The pack shop page. The page itself gets its data from /packs/options, /sets and /me.
app.get("/packs", (req, res) => {
  res.sendFile(__dirname + "/public/packs.html");
});


// GET /packs/options
// What can be bought: the pack types (price, odds) and the sets that have enough cards.
// The page gets each set's name and logo from the /sets route, using these ids.
// Success: 200 and { packTypes: { standard: { price: 50, cardCount: 5, odds: {...} }, ... },
//                    sets: [{ id: "base1", cardCount: 102 }, ...] }
app.get("/packs/options", (req, res) => {
  pool.query(
    `SELECT set_id, COUNT(*) AS card_count
    FROM cards
    GROUP BY set_id
    HAVING COUNT(*) >= $1
    ORDER BY set_id`,
    [minCardsForPack]
  )
    .then((result) => {
      let sets = [];
      for (let row of result.rows) {
        // leave out promo collections and trainer kits
        if (canSellSet(row.set_id)) {
          sets.push({ id: row.set_id, cardCount: Number(row.card_count) });
        }
      }
      res.json({ packTypes: packTypes, sets: sets });
    })
    .catch((error) => {
      console.log(error);
      res.status(500).send("Could not load the packs");
    });
});

// POST /packs/buy
// Buy one pack. Body: { setId: "base1", packType: "standard" }
// authMiddleware makes sure the user is logged in and puts their id in req.userId.
//
// Everything below happens inside ONE database transaction:
// either ALL of it happens (coins taken AND cards saved), or NONE of it does.
// That way a crash halfway can never take someone's coins without giving cards.
//
// Success: 200 and { cards: [{ id, name, localId, rarity, tier, image, copies }, ...], coins: 50 }
//   "copies" is how many of that card the user owns now (1 means it is new for them).
// Errors: 400 (bad request, set not for sale, not enough coins), 403 (not logged in), 500
app.post("/packs/buy", authMiddleware, async (req, res) => {
  let { setId, packType } = req.body || {};

  // Check what was sent. The pack type has to be one of OUR pack types.
  if (typeof setId !== "string" || typeof packType !== "string" || !packTypes.hasOwnProperty(packType)) {
    return res.status(400).send("Invalid pack");
  }
  let pack = packTypes[packType];

  // Promo collections and trainer kits cannot be bought, even if someone sends the request by hand
  if (!canSellSet(setId)) {
    return res.status(400).send("That set is not available as a pack");
  }

  // A transaction needs ONE connection that we keep until we are done
  let client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Is this set big enough to be sold as a pack?
    let sizeResult = await client.query("SELECT COUNT(*) AS n FROM cards WHERE set_id = $1", [setId]);
    if (Number(sizeResult.rows[0].n) < minCardsForPack) {
      await client.query("ROLLBACK");
      return res.status(400).send("That set is not available as a pack");
    }

    // Take the coins, but ONLY if the user has enough. This one query checks and subtracts,
    // so two buys at the same moment cannot both spend the same coins.
    let spent = await client.query(
      `UPDATE users SET coins = coins - $1
      WHERE id = $2 AND coins >= $1
      RETURNING coins`,
      [pack.price, req.userId]
    );
    if (spent.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(400).send("Not enough coins");
    }

    // Open the pack: roll a tier for each slot, pick a card, and save it to the user's collection
    let cards = [];
    for (let slot = 0; slot < pack.cardCount; slot++) {
      let tier = rollTier(pack.odds);
      let card = await pickCard(client, setId, tier);

      await client.query(
        "INSERT INTO user_cards (user_id, card_id) VALUES ($1, $2)",
        [req.userId, card.id]
      );

      // How many copies does the user own now? (Counts copies from earlier packs too.)
      let copiesResult = await client.query(
        "SELECT COUNT(*) AS n FROM user_cards WHERE user_id = $1 AND card_id = $2",
        [req.userId, card.id]
      );

      // card.image is only the start of the address. Add the quality and file type.
      let image = null;
      if (card.image) {
        image = card.image + "/high.webp";
      }

      cards.push({
        id: card.id,
        name: card.name,
        localId: card.local_id,
        rarity: card.rarity,
        tier: card.tier,
        image: image,
        copies: Number(copiesResult.rows[0].n)
      });
    }

    // Below code saves a record of this pack opening, for the pack history on the player's profile.
    // It is part of the same transaction, so there is never a history entry without its cards
    // (or the other way around).
    let opening = await client.query(
      `INSERT INTO pack_openings (user_id, set_id, pack_type, price)
      VALUES ($1, $2, $3, $4)
      RETURNING id`,
      [req.userId, setId, packType, pack.price]
    );
    for (let position = 0; position < cards.length; position++) {
      await client.query(
        "INSERT INTO pack_opening_cards (opening_id, card_id, position) VALUES ($1, $2, $3)",
        [opening.rows[0].id, cards[position].id, position]
      );
    }

    await client.query("COMMIT");
    res.json({ cards: cards, coins: spent.rows[0].coins });
  } catch (error) {
    // Something went wrong. Undo everything, so no coins are lost.
    console.log(error);
    await client.query("ROLLBACK")
    res.status(500).send("Could not open the pack");
  } finally {
    // Give the connection back, whether it worked or not
    client.release();
  }
});

/*
  COLLECTION
*/

// The page that shows a player's cards. The page is the same for everyone.
// collection.js reads the player's name from the address and asks the data route below for their cards.
//   /collection             your own cards (collection.js asks /me who you are)
//   /collection/ZachSiapno        the cards of the player named ZachSiapno, which anyone can look at
app.get("/collection", (req, res) => {
  res.sendFile(__dirname + "/public/collection.html");
});

app.get("/collection/:username", (req, res) => {
  res.sendFile(__dirname + "/public/collection.html");
});


// GET /users/:username/collection (for example /users/ZachSiapno/collection)
// The cards one player owns. Anyone can ask, because collections are public (they will also show on profiles).
// Only the username and the cards are sent. Never an email, a password or the coins.
//
// A player who owns 3 copies of a card still gets ONE entry for it, with "copies": 3.
// The database stores one row per copy (user_cards), so COUNT(*) with GROUP BY adds the copies up.
// total represents every copy of a card added up, unique represents how many different cards.
app.get("/users/:username/collection", (req, res) => {
  pool.query("SELECT id, username FROM users WHERE username = $1", [req.params.username])
    .then((userResult) => {
      if (userResult.rows.length === 0) {
        return res.status(404).send("User not found");
      }
      let user = userResult.rows[0];

      // Every card this player owns, joined to the cards table for its name, picture and so on.
      // GROUP BY c.id puts all copies of the same card into one row.
      return pool.query(
        `SELECT c.id, c.name, c.local_id, c.rarity, c.tier, c.image, c.set_id, COUNT(*) AS copies
        FROM user_cards uc
        JOIN cards c ON c.id = uc.card_id
        WHERE uc.user_id = $1
        GROUP BY c.id
        ORDER BY c.set_id, c.local_id`,
        [user.id]
      ).then((cardResult) => {
        let total = 0;
        let cards = cardResult.rows.map((row) => {
          let copies = Number(row.copies);
          total = total + copies;

          // The table only keeps the start of the picture address. A size and file type are added.
          // low is a smaller picture than the high one used for the pack opening, so a big collection loads faster.
          let image = null;
          if (row.image) {
            image = row.image + "/low.webp";
          }

          return {
            id: row.id,
            name: row.name,
            localId: row.local_id,
            rarity: row.rarity,
            tier: row.tier,
            image: image,
            setId: row.set_id,
            copies: copies
          };
        });

        return res.json({ username: user.username, total: total, unique: cards.length, cards: cards });
      });
    })
    .catch((error) => {
      console.log(error);
      res.status(500).send("Could not load the collection");
    });
});



/*
  FOLLOWING
*/

// POST /follow
// The logged in user follows another user. Body: { following_id: 3 }
// authMiddleware makes sure the user is logged in and puts their id in req.userId.
// Who is doing the following ALWAYS comes from the login cookie (req.userId), never from the body.
// (It used to come from the body, so anyone could make any user follow anyone.)
app.post("/follow", authMiddleware, async (req, res) => {
  const followingId = req.body ? req.body.following_id : undefined;

  // has to be a whole number
  if (!Number.isInteger(followingId)) {
    return res.status(400).send("Invalid user");
  }
  if (followingId === req.userId) {
    return res.status(400).send("You cannot follow yourself");
  }

  try {
    await pool.query(
      `INSERT INTO follows (follower_id, following_id)
      VALUES ($1, $2)
      ON CONFLICT DO NOTHING
      `,
      [req.userId, followingId]
    );
    res.sendStatus(200);
  } catch (err) {
    // 23503 is the database saying "that id is not in the users table"
    if (err.code === "23503") {
      return res.status(400).send("That user does not exist");
    }
    console.log(err);
    res.sendStatus(500);
  }
});



// POST /unfollow
// The logged in user stops following another user. Body: { following_id: 3 }
// Same rules as /follow: the user comes from the login cookie.
app.post("/unfollow", authMiddleware, async (req, res) => {
  const followingId = req.body ? req.body.following_id : undefined;

  if (!Number.isInteger(followingId)) {
    return res.status(400).send("Invalid user");
  }

  try {
    await pool.query(
      `DELETE FROM follows
      WHERE follower_id=$1
      AND following_id=$2
      `,
      [req.userId, followingId]
    );
    res.sendStatus(200);
  } catch (err) {
    console.log(err);
    res.sendStatus(500);
  }
});



/*
  POSTS AND TRADES
*/

// The longest a post's text may be. The same number is in index.html (maxlength) so the page stops typing first.
let maxPostLength = 500;

// Cleans up text sent by the browser.
// Gives back the text with the spaces at both ends removed, or null if it is not text,
// is empty (when "required" is true), or is longer than maxLength.
// If a value is not "required" and was left out, the answer is empty text ("").
function cleanText(value, maxLength, required) {
  if ((value === undefined || value === null) && !required) {
    return "";
  }

  if (typeof value !== "string") {
    return null;
  }

  let text = value.trim();

  if (text.length > maxLength) {
    return null;
  }
  if (required && text.length === 0) {
    return null;
  }

  return text;
}


// GET /cards-search?q=pika
// Looks up cards by name so the person making a trade can pick the card they want.
app.get("/cards-search", async (req, res) => {
  let q = req.query.q;
  if (!q || q.length < 2) {
    return res.json([]);
  }

  try {
    let result = await pool.query(
      `SELECT id, name, local_id, set_id
      FROM cards
      WHERE name ILIKE $1
      ORDER BY name
      LIMIT 10`,
      ["%" + q + "%"]
    );
    res.json(result.rows);
  } catch (err) {
    console.log(err);
    res.status(500).send("Search failed");
  }
});


// GET /posts?q=text
// The feed. If you are logged in, each trade also says if you own the card it wants (i_own_wanted)
// and if you rejected it (rejected_by_me).
// Rejected trades are hidden, UNLESS you typed something in the search bar. That is how you find them later.
app.get("/posts", async (req, res) => {
  let viewerId = getUserId(req.cookies.token);

  let q = req.query.q;
  if (!q) {
    q = "";
  }

  try {
    const data = await pool.query(
      `SELECT
        p.id,
        p.user_id AS poster_id,
        u.username,
        p.content,
        p.post_type,
        p.trade_offer,
        p.trade_want,
        p.trade_status,
        p.created_at,
        p.offer_card_id,
        p.want_card_id,
        oc.image AS offer_image,
        wc.image AS want_image,
        acc.username AS accepted_by_username,
        EXISTS (
          SELECT 1 FROM trade_rejections r
          WHERE r.post_id = p.id AND r.user_id = $1::int
        ) AS rejected_by_me,
        EXISTS (
          SELECT 1 FROM user_cards uc
          WHERE uc.user_id = $1::int AND uc.card_id = p.want_card_id
        ) AS i_own_wanted
      FROM posts p
      JOIN users u ON p.user_id = u.id
      LEFT JOIN users acc ON p.accepted_by = acc.id
      LEFT JOIN cards oc ON p.offer_card_id = oc.id
      LEFT JOIN cards wc ON p.want_card_id = wc.id
      WHERE u.username ILIKE $2
        OR p.content ILIKE $2
        OR p.trade_offer ILIKE $2
        OR p.trade_want ILIKE $2
      ORDER BY p.created_at DESC
      LIMIT 50`,
      [viewerId, "%" + q + "%"]
    );

    let posts = data.rows;

    // The table only keeps the start of the picture address. Add a size and file type.
    posts = posts.map((post) => {
      post.offer_image = post.offer_image ? post.offer_image + "/low.webp" : null;
      post.want_image = post.want_image ? post.want_image + "/low.webp" : null;
      return post;
    });

    // No search text: hide the trades this person rejected
    if (q === "") {
      posts = posts.filter((post) => !post.rejected_by_me);
    }

    res.json(posts);
  } catch (err) {
    console.log(err);
    res.sendStatus(500);
  }
});


// POST /posts
// Make a normal post. The poster is the logged in user (req.userId), never an id sent in the body.
// Success: 201 and { id }. Errors: 400 (empty or too long), 403 (not logged in), 500
app.post("/posts", authMiddleware, async (req, res) => {
  const content = cleanText(req.body ? req.body.content : undefined, maxPostLength, true);

  if (content === null) {
    return res.status(400).send("Write something first (up to " + maxPostLength + " characters)");
  }

  try {
    const result = await pool.query(
      `INSERT INTO posts (user_id, post_type, content)
      VALUES ($1, 'post', $2)
      RETURNING id`,
      [req.userId, content]
    );

    res.status(201).json({ id: result.rows[0].id });
  } catch (err) {
    console.log(err);
    res.status(500).send("Could not save the post");
  }
});


// POST /trade-posts   Body: { content, offerCardId, wantCardId }
// The card names are saved in the old text columns (trade_offer / trade_want),
// so the profile page and the search still work.
app.post("/trade-posts", authMiddleware, async (req, res) => {
  const body = req.body || {};
  const content = cleanText(body.content, maxPostLength, true);
  const offerCardId = body.offerCardId;
  const wantCardId = body.wantCardId;

  if (content === null) {
    return res.status(400).send("Write something first (up to " + maxPostLength + " characters)");
  }
  if (typeof offerCardId !== "string" || typeof wantCardId !== "string" || offerCardId === wantCardId) {
    return res.status(400).send("Pick two different cards");
  }

  try {
    // You can only offer a card you really own
    let owned = await pool.query(
      "SELECT 1 FROM user_cards WHERE user_id = $1 AND card_id = $2 LIMIT 1",
      [req.userId, offerCardId]
    );
    if (owned.rows.length === 0) {
      return res.status(400).send("You do not own the card you are offering");
    }

    let cardRows = await pool.query(
      "SELECT id, name FROM cards WHERE id = ANY($1)",
      [[offerCardId, wantCardId]]
    );
    let names = {};
    for (let row of cardRows.rows) {
      names[row.id] = row.name;
    }
    if (!names[offerCardId] || !names[wantCardId]) {
      return res.status(400).send("Unknown card");
    }

    const result = await pool.query(
      `INSERT INTO posts (user_id, post_type, content, trade_offer, trade_want, offer_card_id, want_card_id)
      VALUES ($1, 'trade', $2, $3, $4, $5, $6)
      RETURNING id`,
      [req.userId, content, names[offerCardId], names[wantCardId], offerCardId, wantCardId]
    );

    res.status(201).json({ id: result.rows[0].id });
  } catch (err) {
    console.log(err);
    res.status(500).send("Could not save the trade post");
  }
});



// PUT /trade-posts/:id
// Edit your own OPEN trade post. Same rules as making a new one (POST /trade-posts):
// the text must be 1 to 500 characters, you must own the card you offer, and the two cards must be
// different cards that exist. The post must be yours and still open (not completed).
app.put("/trade-posts/:id", authMiddleware, async (req, res) => {
  const postId = Number(req.params.id);
  const body = req.body || {};
  const content = cleanText(body.content, maxPostLength, true);
  const offerCardId = body.offerCardId;
  const wantCardId = body.wantCardId;

  if (!Number.isInteger(postId)) {
    return res.status(400).send("Invalid trade");
  }
  if (content === null) {
    return res.status(400).send("Write something first (up to " + maxPostLength + " characters)");
  }
  if (typeof offerCardId !== "string" || typeof wantCardId !== "string" || offerCardId === wantCardId) {
    return res.status(400).send("Pick two different cards");
  }

  try {
    // You can only offer a card you really own
    const owned = await pool.query(
      "SELECT 1 FROM user_cards WHERE user_id = $1 AND card_id = $2 LIMIT 1",
      [req.userId, offerCardId]
    );
    if (owned.rows.length === 0) {
      return res.status(400).send("You do not own the card you are offering");
    }

    // Both cards have to exist. The names are saved in the old text columns, as in POST /trade-posts.
    const cardRows = await pool.query(
      "SELECT id, name FROM cards WHERE id = ANY($1)",
      [[offerCardId, wantCardId]]
    );
    const names = {};
    for (const row of cardRows.rows) {
      names[row.id] = row.name;
    }
    if (!names[offerCardId] || !names[wantCardId]) {
      return res.status(400).send("Unknown card");
    }

    // The WHERE makes sure it is YOUR post, it is a trade, and it is still open
    const result = await pool.query(
      `UPDATE posts
      SET content = $1, trade_offer = $2, trade_want = $3, offer_card_id = $4, want_card_id = $5
      WHERE id = $6 AND user_id = $7 AND post_type = 'trade' AND trade_status = 'open'
      RETURNING id`,
      [content, names[offerCardId], names[wantCardId], offerCardId, wantCardId, postId, req.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).send("Trade not found");
    }

    res.sendStatus(200);
  } catch (err) {
    console.log(err);
    res.status(500).send("Could not save the trade post");
  }
});



// POST /trades/:id/reject
// Hides this trade for the logged in person ONLY. Nothing is deleted, so everyone else still sees it.
app.post("/trades/:id/reject", authMiddleware, async (req, res) => {
  let postId = Number(req.params.id);

  try {
    await pool.query(
      `INSERT INTO trade_rejections (post_id, user_id)
      SELECT id, $2 FROM posts WHERE id = $1 AND post_type = 'trade'
      ON CONFLICT DO NOTHING`,
      [postId, req.userId]
    );
    res.json({ message: "Rejected" });
  } catch (err) {
    console.log(err);
    res.status(500).send("Could not reject the trade");
  }
});


// POST /trades/:id/accept
// One transaction: either the whole swap happens or none of it does.
app.post("/trades/:id/accept", authMiddleware, async (req, res) => {
  let postId = Number(req.params.id);

  let client = await pool.connect();

  try {
    await client.query("BEGIN");

    // FOR UPDATE locks this trade so two people cannot accept it at the same time
    let tradeResult = await client.query(
      `SELECT id, user_id, offer_card_id, want_card_id
      FROM posts
      WHERE id = $1 AND post_type = 'trade' AND trade_status = 'open'
      FOR UPDATE`,
      [postId]
    );
    let trade = tradeResult.rows[0];

    if (!trade || !trade.offer_card_id || !trade.want_card_id) {
      await client.query("ROLLBACK");
      return res.status(404).send("This trade is not available");
    }
    if (trade.user_id === req.userId) {
      await client.query("ROLLBACK");
      return res.status(400).send("You cannot accept your own trade");
    }

    let mine = await client.query(
      "SELECT id FROM user_cards WHERE user_id = $1 AND card_id = $2 LIMIT 1",
      [req.userId, trade.want_card_id]
    );
    if (mine.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(400).send("You do not own the card they want");
    }

    let theirs = await client.query(
      "SELECT id FROM user_cards WHERE user_id = $1 AND card_id = $2 LIMIT 1",
      [trade.user_id, trade.offer_card_id]
    );
    if (theirs.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(400).send("The poster no longer owns the offered card");
    }

    // The swap: each card row now belongs to the other person
    await client.query("UPDATE user_cards SET user_id = $1 WHERE id = $2", [req.userId, theirs.rows[0].id]);
    await client.query("UPDATE user_cards SET user_id = $1 WHERE id = $2", [trade.user_id, mine.rows[0].id]);

    await client.query(
      `UPDATE posts SET trade_status = 'completed', accepted_by = $1, accepted_at = NOW() WHERE id = $2`,
      [req.userId, postId]
    );

    await client.query("COMMIT");
    res.json({ message: "Trade completed" });
  } catch (err) {
    console.log(err);
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.log(rollbackError);
    }
    res.status(500).send("Could not complete the trade");
  } finally {
    client.release();
  }
});



// GET /users/:username/trades
// The trade posts of one player, newest first. Anyone can read them.
// Success: 200 and a list of posts (an empty list if there are none or there is no such player).
app.get("/users/:username/trades", async (req, res) => {
  const { username } = req.params;

  try {
    const result = await pool.query(
      `
      SELECT p.*,
             oc.image AS offer_image,
             wc.image AS want_image
      FROM posts p
      JOIN users u
          ON p.user_id = u.id
      LEFT JOIN cards oc
          ON p.offer_card_id = oc.id
      LEFT JOIN cards wc
          ON p.want_card_id = wc.id
      WHERE u.username = $1
      AND p.post_type = 'trade'
      ORDER BY p.created_at DESC
      `,
      [username]
    );
    // The table only keeps the start of the picture address. Add a size and file type (same as /posts does).
    const trades = result.rows.map((post) => {
      post.offer_image = post.offer_image ? post.offer_image + "/low.webp" : null;
      post.want_image = post.want_image ? post.want_image + "/low.webp" : null;
      return post;
    });

    res.json(trades);
  } catch (err) {
    console.log(err);
    res.status(500).send("Could not load the trades");
  }
});

/*
  CARD SEARCH (the marketplace page)
*/

// How many cards one batch of search results has. The page asks for the next batch with page=2, page=3 ...
let searchPageSize = 60;

// How a card's tier is turned into a number (common is lowest, legendary is highest), so SQL can sort by rarity.
let tierRank = "CASE tier WHEN 'common' THEN 0 WHEN 'uncommon' THEN 1 WHEN 'rare' THEN 2 WHEN 'ultra' THEN 3 WHEN 'legendary' THEN 4 ELSE 0 END";

// The ways the results can be sorted. The word the page sends (name, rarity or set) picks one of these.
// This SQL is written here, by us. It is never built from text the browser sends, so nothing a visitor
// types can end up inside the SQL.
// local_id is text, so sorting by LENGTH first puts "2" before "10" (shorter numbers first).
// The last item, id, makes sure cards with everything else equal always come in the same order,
// otherwise a card could show up on two batches or on none.
let searchSorts = {
  name: "name ASC, set_id ASC, LENGTH(local_id) ASC, local_id ASC, id ASC",
  rarity: tierRank + " DESC, name ASC, set_id ASC, LENGTH(local_id) ASC, local_id ASC, id ASC",
  set: "set_id ASC, LENGTH(local_id) ASC, local_id ASC, id ASC"
};


// GET /catalog/cards
// Search every card in our cards table (the cards imported from TCGdex), across all sets.
// Every part of the address after the ? is optional, and the ones that are given all have to match:
//   name    part of a card's name, any capitals ("grenin" finds every Greninja)
//   tier    common, uncommon, rare, ultra or legendary
//   rarity  the exact rarity from TCGdex, like "Rare Holo" (the list of them is at /catalog/filters)
//   set     a set's id, like "base1"
//   sort    name (the default), rarity (highest first) or set
//   page    1 (the default), 2, 3 ... one batch of 60 cards each
// Example: /catalog/cards?name=greninja&tier=legendary&sort=rarity
//
// Success: 200 and { total: 134, page: 1, pageSize: 60,
//                    cards: [{ id, name, localId, rarity, tier, image, setId }, ...] }
//   total is how many cards match in all, not only the ones in this batch.
// Errors: 400 (a value that makes no sense, like tier=banana) or 500
app.get("/catalog/cards", (req, res) => {
  // Read what was sent. Anything that is not text counts as "not given".
  let name = typeof req.query.name === "string" ? req.query.name.trim() : "";
  let tier = typeof req.query.tier === "string" ? req.query.tier : "";
  let rarity = typeof req.query.rarity === "string" ? req.query.rarity : "";
  let setId = typeof req.query.set === "string" ? req.query.set : "";
  let sort = typeof req.query.sort === "string" ? req.query.sort : "name";
  let page = req.query.page === undefined ? 1 : Number(req.query.page);

  // Check it. A value that makes no sense gets a 400, not a guess.
  if (name.length > 100) {
    return res.status(400).send("The name is too long");
  }
  if (tier !== "" && !tierOrder.includes(tier)) {
    return res.status(400).send("Unknown rarity tier");
  }
  if (!searchSorts.hasOwnProperty(sort)) {
    return res.status(400).send("Unknown sort");
  }
  if (!Number.isInteger(page) || page < 1) {
    return res.status(400).send("Invalid page");
  }

  // Build the WHERE part of the query: one condition for each box that was filled in.
  // The values are never put into the SQL text. They go in the list "values", and the text only
  // says $1, $2 ... where each one belongs. That is what keeps the search safe.
  let conditions = [];
  let values = [];

  if (name !== "") {
    // In a LIKE search, % and _ are wildcards. Put a backslash in front of them (and of a backslash),
    // so that a card search for "100%" looks for the real characters.
    let escaped = name.replace(/[\\%_]/g, "\\$&");
    values.push("%" + escaped + "%");           // the % on both ends means "anywhere in the name"
    conditions.push("name ILIKE $" + values.length);    // ILIKE ignores capital letters
  }
  if (tier !== "") {
    values.push(tier);
    conditions.push("tier = $" + values.length);
  }
  if (rarity !== "") {
    values.push(rarity);
    conditions.push("rarity = $" + values.length);
  }
  if (setId !== "") {
    values.push(setId);
    conditions.push("set_id = $" + values.length);
  }

  let where = "";
  if (conditions.length > 0) {
    where = "WHERE " + conditions.join(" AND ");
  }

  // Two questions for the database: how many cards match in all, and the cards in this batch.
  // Promise.all sends both at the same time and waits for both answers (like the /sets route does).
  // The second question needs two more values: how many to take (LIMIT) and how many to skip (OFFSET).
  let batchValues = values.concat([searchPageSize, (page - 1) * searchPageSize]);

  Promise.all([
    pool.query("SELECT COUNT(*) AS n FROM cards " + where, values),
    pool.query(
      `SELECT id, name, local_id, rarity, tier, image, set_id
      FROM cards
      ${where}
      ORDER BY ${searchSorts[sort]}
      LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      batchValues
    )
  ])
    .then((results) => {
      let countResult = results[0];
      let cardResult = results[1];

      let cards = cardResult.rows.map((row) => {
        // The table only keeps the start of the picture address. A size and file type are added.
        // low is the smaller picture, which is enough for a grid of cards.
        let image = null;
        if (row.image) {
          image = row.image + "/low.webp";
        }

        return {
          id: row.id,
          name: row.name,
          localId: row.local_id,
          rarity: row.rarity,
          tier: row.tier,
          image: image,
          setId: row.set_id
        };
      });

      res.json({
        total: Number(countResult.rows[0].n),
        page: page,
        pageSize: searchPageSize,
        cards: cards
      });
    })
    .catch((error) => {
      console.log(error);
      res.status(500).send("Could not search the cards");
    });
});


// GET /catalog/filters
// What the search boxes on the marketplace page can offer: every rarity that exists in the cards table
// (with its tier and how many cards have it) and every set that has cards (with how many).
// The page fills its dropdowns from this. It gets the sets' names from /sets, using the ids here.
// Success: 200 and { rarities: [{ rarity: "Rare Holo", tier: "rare", count: 120 }, ...],
//                    sets: [{ id: "base1", count: 102 }, ...] }
app.get("/catalog/filters", (req, res) => {
  Promise.all([
    pool.query(
      `SELECT rarity, tier, COUNT(*) AS n
      FROM cards
      WHERE rarity IS NOT NULL
      GROUP BY rarity, tier
      ORDER BY rarity`
    ),
    pool.query(
      `SELECT set_id, COUNT(*) AS n
      FROM cards
      GROUP BY set_id
      ORDER BY set_id`
    )
  ])
    .then((results) => {
      let rarities = results[0].rows.map((row) => {
        return { rarity: row.rarity, tier: row.tier, count: Number(row.n) };
      });
      let sets = results[1].rows.map((row) => {
        return { id: row.set_id, count: Number(row.n) };
      });

      res.json({ rarities: rarities, sets: sets });
    })
    .catch((error) => {
      console.log(error);
      res.status(500).send("Could not load the search options");
    });
});

/*
  BUYING COINS WITH STRIPE (test mode)

  The steps, from the player's side:
    1. The player clicks "Buy" on the /coins page.            -> POST /coins/checkout
    2. Our server asks Stripe for a checkout page and sends the player there.
    3. The player pays on Stripe's page (test card 4242 4242 4242 4242).
    4. Stripe sends US a message (a "webhook") saying the payment worked.   -> POST /stripe/webhook
    5. Our server adds the coins.
    6. Stripe sends the player back to /coins?status=success.

  The coins are added ONLY in step 5, because only the webhook message proves the money arrived.
*/

// The coin packs for sale. The PRICES LIVE HERE, on the server. The browser only sends which pack
// it wants, never a price, so nobody can change the price by editing the page.
// price is in cents (Stripe counts money in cents): 199 means $1.99.
let coinPacks = {
  small:  { coins: 200,  price: 199 },
  medium: { coins: 600,  price: 599 },
  large:  { coins: 1500, price: 1999 }
};

// Where Stripe sends the player back to. On a real website, put "siteUrl" in env.json
// (for example "https://our-app.onrender.com"). On your own computer it is localhost.
// RENDER_EXTERNAL_URL is filled in by Render itself (your https://....onrender.com address).
let siteUrl = env.siteUrl || process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || `http://${hostname}:${port}`;


// GET /coins
// The page where coins are bought. The page gets its data from /coins/options, /coins/history and /me.
app.get("/coins", (req, res) => {
  res.sendFile(__dirname + "/public/coins.html");
});


// GET /coins/options
app.get("/coins/options", (req, res) => {
  res.json({ packs: coinPacks });
});


// GET /coins/history
// The logged in player's last 10 coin purchases, newest first.
// Success: 200 and [{ id, coins, amountCents, createdAt }, ...]   Errors: 403 (not logged in), 500
app.get("/coins/history", authMiddleware, (req, res) => {
  pool.query(
    `SELECT id, coins, amount_cents, created_at
    FROM coin_purchases
    WHERE user_id = $1
    ORDER BY id DESC
    LIMIT 10`,
    [req.userId]
  )
    .then((result) => {
      let purchases = [];
      for (let row of result.rows) {
        purchases.push({
          id: row.id,
          coins: row.coins,
          amountCents: row.amount_cents,
          createdAt: row.created_at
        });
      }
      res.json(purchases);
    })
    .catch((error) => {
      console.log(error);
      res.status(500).send("Could not load your purchases");
    });
});


// POST /coins/checkout
// Start a purchase. Body: { packId: "small" }
// Success: 200 and { url: "https://checkout.stripe.com/..." }. The page sends the player to that address.
// Errors: 400 (not one of our packs), 403 (not logged in), 500 (Stripe is not set up or did not answer)
app.post("/coins/checkout", authMiddleware, (req, res) => {
  if (stripe === null) {
    return res.status(500).send("Buying coins is not set up on this server");
  }

  let { packId } = req.body || {};

  // The pack has to be one of OUR packs. (hasOwnProperty stops names like "constructor".)
  if (typeof packId !== "string" || !coinPacks.hasOwnProperty(packId)) {
    return res.status(400).send("Invalid coin pack");
  }
  let pack = coinPacks[packId];

  // Ask Stripe to make a checkout page for exactly this pack.
  stripe.checkout.sessions.create({
    mode: "payment",   // one payment (not a subscription)
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: pack.price,
          product_data: { name: pack.coins + " coins" }
        }
      }
    ],
    // This portion is to help remember WHO is buying WHAT. Stripe hands this back to us in the webhook message.
    metadata: { userId: String(req.userId), packId: packId },
    success_url: siteUrl + "/coins?status=success",
    cancel_url: siteUrl + "/coins?status=cancelled"
  })
    .then((session) => {
      res.json({ url: session.url });
    })
    .catch((error) => {
      console.log(error.message);
      res.status(500).send("Could not start the payment");
    });
});


// POST /stripe/webhook
// Stripe calls this route by itself after a payment. A player never visits it.
// There is no login here (Stripe has no cookie). The SIGNATURE is what proves the message is real.
// express.raw gives us the body as the exact original bytes, which the signature check needs.
// (That is also why express.json() is skipped for this one address at the top of server.js.)
//
// We answer 200 when we are done with a message, so Stripe stops sending it.
// We answer 400 for a fake or damaged message, and 500 if our database failed
// (Stripe tries again later after a 500, which is what we want).
app.post("/stripe/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  if (stripe === null || !stripeWebhookSecret) {
    return res.status(500).send("Webhooks are not set up on this server");
  }

  // Check the signature. This throws an error if the message was not really sent by Stripe.
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      req.headers["stripe-signature"],
      stripeWebhookSecret
    );
  } catch (error) {
    console.log("Bad webhook signature:", error.message);
    return res.status(400).send("Bad signature");
  }

  // Stripe sends many kinds of events. We only care that a checkout was completed.
  if (event.type !== "checkout.session.completed") {
    return res.json({ received: true });
  }

  let session = event.data.object;
  let userId = Number(session.metadata && session.metadata.userId);
  let pack = null;
  if (session.metadata && coinPacks.hasOwnProperty(session.metadata.packId)) {
    pack = coinPacks[session.metadata.packId];
  }

  // Only pay out for a finished payment that matches one of OUR packs and its price.
  // The coin amount comes from OUR list, not from anything in the message.
  if (session.payment_status !== "paid" || !Number.isInteger(userId) || pack === null ||
      session.amount_total !== pack.price) {
    console.log("Ignored a checkout we could not match:", session.id);
    return res.json({ received: true });
  }

  let client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Save the purchase. If this session id was already saved (Stripe sent the message twice),
    // ON CONFLICT DO NOTHING saves nothing and RETURNING gives back no row.
    let saved = await client.query(
      `INSERT INTO coin_purchases (user_id, stripe_session_id, coins, amount_cents)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (stripe_session_id) DO NOTHING
      RETURNING id`,
      [userId, session.id, pack.coins, pack.price]
    );

    // Add the coins only the FIRST time. Saving the purchase and adding the coins
    // are in one transaction, so we can never do one without the other.
    if (saved.rows.length > 0) {
      await client.query("UPDATE users SET coins = coins + $1 WHERE id = $2", [pack.coins, userId]);
      console.log("Added " + pack.coins + " coins to user " + userId);
    }

    await client.query("COMMIT");
    res.json({ received: true });
  } catch (error) {
    console.log(error);
    await client.query("ROLLBACK");
    res.status(500).send("Could not save the purchase");
  } finally {
    client.release();
  }
});


// GET /users/:username/packs
// A player's pack history: their 20 most recent pack openings, newest first, with the cards from each.
// Public (like the collection): anyone can see which packs a player opened.
// Success: 200 and [{ id, setId, packType, price, createdAt,
//                     cards: [{ id, name, localId, rarity, tier, image }, ...] }, ...]
// Errors: 404 (no such player), 500
app.get("/users/:username/packs", (req, res) => {
  pool.query("SELECT id FROM users WHERE username = $1", [req.params.username])
    .then((userResult) => {
      if (userResult.rows.length === 0) {
        res.status(404).send("User not found");
        return;
      }

      // The inner SELECT picks this player's 20 newest openings. Then each opening is joined with its
      // cards. The rows come back newest opening first, and the cards of one opening in pack order.
      return pool.query(
        `SELECT po.id AS opening_id, po.set_id, po.pack_type, po.price, po.created_at,
          c.id, c.name, c.local_id, c.rarity, c.tier, c.image
        FROM (
          SELECT * FROM pack_openings WHERE user_id = $1 ORDER BY id DESC LIMIT 20
        ) po
        JOIN pack_opening_cards pc ON pc.opening_id = po.id
        JOIN cards c ON c.id = pc.card_id
        ORDER BY po.id DESC, pc.position`,
        [userResult.rows[0].id]
      ).then((result) => {
        // Every row is ONE card. Rows of the same opening are next to each other,
        // so start a new opening whenever the opening id changes.
        let openings = [];
        let current = null;

        for (let row of result.rows) {
          if (current === null || current.id !== row.opening_id) {
            current = {
              id: row.opening_id,
              setId: row.set_id,
              packType: row.pack_type,
              price: row.price,
              createdAt: row.created_at,
              cards: []
            };
            openings.push(current);
          }

          // row.image is only the start of the address. Add the quality and file type.
          let image = null;
          if (row.image) {
            image = row.image + "/low.webp";
          }

          current.cards.push({
            id: row.id,
            name: row.name,
            localId: row.local_id,
            rarity: row.rarity,
            tier: row.tier,
            image: image
          });
        }

        res.json(openings);
      });
    })
    .catch((error) => {
      console.log(error);
      res.status(500).send("Could not load the pack history");
    });
});

// GET /history
// A shortcut to the logged in player's Buy history. Any page can link to /history without knowing the name.
// It looks at the login cookie, finds the player's name, and sends the browser on to
// their profile with the Buy history tab already open: profile.html?user=zach&tab=history
// Nobody logged in: send them to the login page instead.
app.get("/history", (req, res) => {
  let userId = getUserId(req.cookies.token);

  if (userId === null) {
    return res.redirect("/login.html");
  }

  pool.query("SELECT username FROM users WHERE id = $1", [userId])
    .then((result) => {
      if (result.rows.length === 0) {
        return res.redirect("/login.html");
      }
      res.redirect("/profile.html?user=" + encodeURIComponent(result.rows[0].username) + "&tab=history");
    })
    .catch((error) => {
      console.log(error);
      res.status(500).send("Could not open your history");
    });
});


app.listen(port, hostname, () => {
  console.log(`http://${hostname}:${port}`);
});