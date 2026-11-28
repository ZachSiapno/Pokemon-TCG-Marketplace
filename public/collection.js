// for collection.html
//
// Shows the cards a player owns. What this file does:
//   1. Works out whose collection to show: the name in the address (/collection/ZachSiapno),
//      or, for plain /collection, whoever is logged in (asked from GET /me).
//   2. Asks our server for that player's cards (GET /users/:username/collection).
//   3. Shows the cards in a grid. A card owned more than once is shown one time with a badge like x3.
//   4. Lets the visitor filter by name, set and rarity, and sort the cards.
//
// Two words are used a lot below, so here is what they mean:
//   "total"     = every copy the player owns added up. Owning 3 copies of one card counts as 3.
//   "different" = every card counted once, no matter how many copies. Owning 3 copies of one card counts as 1.
// Example: a player with 3 copies of Pikachu and 1 copy of Mew has a total of 4 cards, and 2 different cards.
//
// Elements this file needs from collection.html:
//     title, message                         the heading and the status line
//     summary, counts, tierCounts            the line with the totals and the rarity pills
//     controls, search, setFilter, tierFilter, sortBy    the filter and sort boxes
//     showing, grid                          the "Showing ..." line and the cards

// Every element is looked up once here, so the functions below can use them
let title = document.getElementById("title");
let message = document.getElementById("message");
let summaryDiv = document.getElementById("summary");
let countsText = document.getElementById("counts");
let tierCountsList = document.getElementById("tierCounts");
let controlsDiv = document.getElementById("controls");
let searchBox = document.getElementById("search");
let setFilter = document.getElementById("setFilter");
let tierFilter = document.getElementById("tierFilter");
let sortBy = document.getElementById("sortBy");
let showingText = document.getElementById("showing");
let grid = document.getElementById("grid");

// What the page remembers while it is open
let allCards = [];            // every different card the player owns, exactly as the server sent them
let isMine = false;           // true when this is the logged in player's own collection

// The tiers from lowest to highest, with the words to show for them.
// The position in this list is the tier's rank: common is 0 and legendary is 4.
// Sorting by rarity uses that rank (see sortCards).
let tierNames = ["common", "uncommon", "rare", "ultra", "legendary"];
let tierLabels = {
    common: "Common",
    uncommon: "Uncommon",
    rare: "Rare",
    ultra: "Ultra",
    legendary: "Legendary"
};

// Shows a message at the top of the page. Red for a problem, black for everything else.
function showMessage(text, isError) {
    if (isError) {
        message.style.color = "red";
    } else {
        message.style.color = "black";
    }
    message.textContent = text;
}

// ---------- finding out whose collection this is ----------

// Reads the player's name from the address in the browser's address bar.
// The address is /collection or /collection/ZachSiapno.
// Gives back "ZachSiapno" for the second one, or null for plain /collection (no name in the address).
function getNameFromAddress() {
    // Splitting "/collection/ZachSiapno" at every "/" gives ["", "collection", "ZachSiapno"].
    // So the name, if there is one, is the item at position 2.
    let parts = window.location.pathname.split("/");

    if (parts.length > 2 && parts[2] !== "") {
        // A name with a space in it is written like "my%20name" in an address.
        // decodeURIComponent turns it back into "my name".
        return decodeURIComponent(parts[2]);
    }

    return null;
}

// Asks the server who is logged in (GET /me).
// Gives back that player's username, or null if nobody is logged in.
function findLoggedInName() {
    return fetch("/me").then(async (response) => {
        // /me answers with an error when nobody is logged in. That is not a problem here, it just means "nobody".
        if (!response.ok) {
            return null;
        }

        let data = await response.json();
        return data.username;
    }).catch((error) => {
        console.log(error);
        return null;
    });
}

// ---------- showing the summary ----------

// Fills in the summary at the top of the page: one line with the totals,
// and one small pill for each rarity saying how many cards of that rarity the player owns.
// "data" is the answer from the server: { username, total, unique, cards: [...] }
function showSummary(data) {
    summaryDiv.hidden = false;

    // The line with the totals, for example "25 cards, 21 different".
    // That means the player owns 25 cards in total (copies included), and 21 of them are different cards.
    // "card" is used instead of "cards" when the total is exactly 1.
    let cardWord = "cards";
    if (data.total === 1) {
        cardWord = "card";
    }
    countsText.textContent = data.total + " " + cardWord + ", " + data.unique + " different";

    // Count how many cards the player owns in each tier.
    // First every tier starts at 0 ...
    let perTier = {};
    for (let tier of tierNames) {
        perTier[tier] = 0;
    }
    // ... then each card adds its copies to its own tier. (3 copies of a rare card add 3 to "rare".)
    for (let card of data.cards) {
        perTier[card.tier] = perTier[card.tier] + card.copies;
    }

    // Make one pill for each tier, like "Rare: 4".
    // The loop counts down from the last tier to the first, so the best tier (legendary) is shown first.
    tierCountsList.textContent = "";
    for (let i = tierNames.length - 1; i >= 0; i--) {
        let tier = tierNames[i];
        let pill = document.createElement("li");
        pill.dataset.tier = tier;      // collection.css reads this to color the pill's border
        pill.textContent = tierLabels[tier] + ": " + perTier[tier];
        tierCountsList.appendChild(pill);
    }
}

// Adds a choice to the Set box for every set the player owns a card from.
// At first the choice just says the set's id (like "base1"). showSetNames() swaps in real names later.
function fillSetChoices() {
    // Build a list of the sets, with each set in it only once.
    // A player with 20 cards from base1 should still get just ONE "base1" choice.
    let setIds = [];
    for (let card of allCards) {
        // only add the set if it is not in the list yet
        if (!setIds.includes(card.setId)) {
            setIds.push(card.setId);
        }
    }
    // Put the ids in alphabetical order so the choices are easy to find
    setIds.sort();

    // Make one <option> (one choice in the dropdown) for each set and add it to the Set box.
    // The "value" is what showCards() compares against a card's set. The text is what the visitor sees.
    for (let setId of setIds) {
        let option = document.createElement("option");
        option.value = setId;
        option.textContent = setId;
        setFilter.appendChild(option);
    }
}

// Asks the server for the set names (the same GET /sets the marketplace uses) and puts them in the Set box.
// If that fails (it needs TCGdex), the ids just stay. The collection works fine either way.
function showSetNames() {
    fetch("/sets").then(async (response) => {
        // if the server could not get the sets, leave the ids as they are
        if (!response.ok) {
            return;
        }
        let sets = await response.json();

        // Turn the list of sets into a lookup table, so that a set's name can be found from its id.
        // After this loop, nameOf["base1"] is "Base Set".
        // (Searching the whole list again for every choice in the dropdown would be slower and harder to read.)
        let nameOf = {};
        for (let set of sets) {
            nameOf[set.id] = set.name;
        }

        // Go through the choices already in the Set box and replace each id with the real name.
        // The first choice ("All sets") has an empty value, so it is skipped.
        // A set that is missing from the lookup table keeps its id.
        for (let option of setFilter.options) {
            if (option.value !== "" && nameOf[option.value]) {
                option.textContent = nameOf[option.value];
            }
        }
    }).catch((error) => {
        console.log(error);
    });
}

// ---------- the grid ----------

// Makes the box for one card and gives it back (the caller adds it to the page).
// "card" is one entry from the server: { id, name, localId, rarity, tier, image, setId, copies }
function makeCard(card) {
    // The whole box is a link to the card's page
    let box = document.createElement("a");
    box.className = "owned-card";
    box.href = "/card/" + encodeURIComponent(card.id);
    box.dataset.tier = card.tier;      // collection.css reads this to color the border

    // What to show in place of the picture when a card has no picture, or the picture does not load.
    // It is made now but only added to the page if it is needed.
    let noImage = document.createElement("div");
    noImage.className = "noimage";
    noImage.textContent = card.name;

    if (card.image) {
        let picture = document.createElement("img");
        picture.src = card.image;
        picture.alt = card.name;
        picture.loading = "lazy";      // the browser only loads pictures that are close to the screen
        // If the picture fails to load (TCGdex is down, for example), swap it for the name
        picture.addEventListener("error", () => {
            picture.replaceWith(noImage);
        });
        box.appendChild(picture);
    } else {
        // the card has no picture address at all
        box.appendChild(noImage);
    }

    // The text under the picture: the name on top, then "#number - rarity"
    let info = document.createElement("div");
    info.className = "info";
    let cardName = document.createElement("strong");
    cardName.textContent = card.name;
    info.appendChild(cardName);
    let details = document.createElement("span");
    details.textContent = "#" + card.localId + " - " + card.rarity;
    info.appendChild(details);
    box.appendChild(info);

    // The badge in the corner shows how many copies the player owns: x2, x3 and so on.
    // A card owned once gets no badge.
    if (card.copies > 1) {
        let badge = document.createElement("span");
        badge.className = "copies";
        badge.textContent = "x" + card.copies;
        box.appendChild(badge);
    }

    return box;
}

// Puts the cards in order and gives back the ordered list. "sortName" is the value of the Sort box.
// The server already sends the cards by set and number, so "set" needs no work: the order they came in is kept.
function sortCards(cards, sortName) {
    // Make a copy first, because sort() rearranges the list it is called on.
    // This way allCards keeps its original order and "Set and number" can always go back to it.
    let sorted = cards.slice();

    if (sortName === "rarity") {
        // Highest tier first. Cards of the same tier go in alphabetical order by name.
        // sort() calls this function with two cards (a and b) over and over to decide which goes first.
        // A negative answer puts a first, a positive answer puts b first, and 0 means they are equal.
        sorted.sort((a, b) => {
            // The tier's position in tierNames is its rank (common 0 ... legendary 4).
            // b minus a is positive when b has the higher rank, which puts b first.
            let difference = tierNames.indexOf(b.tier) - tierNames.indexOf(a.tier);
            if (difference !== 0) {
                return difference;
            }
            // same tier: alphabetical by name (localeCompare compares two pieces of text)
            return a.name.localeCompare(b.name);
        });
    } else if (sortName === "name") {
        // Alphabetical by name, A to Z
        sorted.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortName === "copies") {
        // The most copies first. Cards with the same number of copies go in alphabetical order by name.
        sorted.sort((a, b) => {
            if (b.copies !== a.copies) {
                return b.copies - a.copies;
            }
            return a.name.localeCompare(b.name);
        });
    }

    return sorted;
}

// Rebuilds the grid from the cards that match the boxes at the top.
// This runs every time a box changes, and once when the page first loads.
function showCards() {
    // What the visitor chose. The search text is lowercased so "PIKA" and "pika" match the same cards.
    let search = searchBox.value.trim().toLowerCase();
    let setId = setFilter.value;      // "" means "All sets"
    let tier = tierFilter.value;      // "" means "All rarities"

    // Keep only the cards that pass all three filters.
    // Returning false drops a card, and returning true keeps it.
    let matching = allCards.filter((card) => {
        // a set was chosen, and this card is from a different set
        if (setId !== "" && card.setId !== setId) {
            return false;
        }
        // a rarity was chosen, and this card has a different one
        if (tier !== "" && card.tier !== tier) {
            return false;
        }
        // the card's name has to contain the search text. An empty search matches every card.
        return card.name.toLowerCase().includes(search);
    });

    // Put what is left in the order chosen in the Sort box
    matching = sortCards(matching, sortBy.value);

    // Empty the grid, then add a box for each card that is left
    grid.textContent = "";
    for (let card of matching) {
        grid.appendChild(makeCard(card));
    }

    // The line above the grid says how many different cards are showing
    if (matching.length === allCards.length) {
        // nothing was filtered out
        showingText.textContent = "Showing all " + allCards.length + " different cards";
    } else if (matching.length === 0) {
        showingText.textContent = "No cards match those filters.";
    } else {
        // for example "Showing 3 of 21 different cards"
        showingText.textContent = "Showing " + matching.length + " of " + allCards.length + " different cards";
    }
}

// Each box redraws the grid when the visitor changes it.
// "input" fires on every key typed in the search box. "change" fires when a choice is picked in a dropdown.
searchBox.addEventListener("input", showCards);
setFilter.addEventListener("change", showCards);
tierFilter.addEventListener("change", showCards);
sortBy.addEventListener("change", showCards);

// ---------- loading ----------

// Asks the server for the player's cards and shows everything on the page.
function loadCollection(username) {
    return fetch("/users/" + encodeURIComponent(username) + "/collection").then(async (response) => {
        // 404 means there is no player with this name
        if (response.status === 404) {
            title.textContent = "Collection";
            showMessage("There is no player named " + username + ".", true);
            return;
        }
        // any other error, such as the server or database failing
        if (!response.ok) {
            showMessage("Could not load the collection. Try again in a moment.", true);
            return;
        }

        let data = await response.json();

        // The heading: "Your collection" for the logged in player's own, otherwise "ZachSiapno's collection"
        if (isMine) {
            title.textContent = "Your collection";
        } else {
            title.textContent = data.username + "'s collection";
        }
        document.title = title.textContent;      // the text on the browser tab

        // A player with no cards yet: say so, and stop here (there is nothing to filter or sort)
        if (data.cards.length === 0) {
            if (isMine) {
                showMessage("You do not have any cards yet.", false);
                // a link to the shop, added after the message text
                let link = document.createElement("a");
                link.href = "/packs";
                link.textContent = " Buy a pack";
                message.appendChild(link);
            } else {
                showMessage(data.username + " does not have any cards yet.", false);
            }
            return;
        }

        // The player has cards. Clear the "Loading..." text and show everything.
        message.textContent = "";
        allCards = data.cards;
        showSummary(data);
        fillSetChoices();
        controlsDiv.hidden = false;
        showCards();
        // Ask for the real set names last. The grid is already on the screen, so it never waits for this.
        showSetNames();
    });
}

// ---------- start ----------

// This is where the page starts running.
// It works out whose collection to show, then loads it.
findLoggedInName().then((loggedInName) => {
    let nameInAddress = getNameFromAddress();

    // Plain /collection (no name in the address) while nobody is logged in:
    // there is no collection to show, so ask the visitor to log in.
    if (nameInAddress === null && loggedInName === null) {
        title.textContent = "Collection";
        showMessage("", false);
        let link = document.createElement("a");
        link.href = "/login.html";
        link.textContent = "Log in";
        message.appendChild(link);
        message.appendChild(document.createTextNode(" to see your collection."));
        return;
    }

    // Use the name from the address if there is one, otherwise the logged in player's name
    let username = nameInAddress;
    if (username === null) {
        username = loggedInName;
    }

    // It is the player's own collection if the name being shown is the logged in name.
    // (Opening /collection/ZachSiapno while logged in as ZachSiapno is also "your collection".)
    isMine = (username === loggedInName);

    return loadCollection(username);
}).catch((error) => {
    console.log(error);
    showMessage("Could not load the collection. Try again in a moment.", true);
});