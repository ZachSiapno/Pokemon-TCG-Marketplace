// for packs.html
//
// The pack shop. What this file does:
//   1. Asks our server what can be bought (GET /packs/options) and for the names and logos of the sets
//      (GET /sets, the same list market.html uses), and shows each set in a box with a Buy button.
//   2. Asks who is logged in and how many coins they have (GET /me).
//   3. When Buy is clicked, asks the server to open the pack (POST /packs/buy). The SERVER picks the
//      cards and takes the coins. This file only shows what it sent back.
//   4. Shows the 5 cards face down. Clicking a card flips it over.
//
// The cards are already saved to your collection when the server answers, so closing the page
// halfway through the reveal loses nothing.
//
// Elements this file needs from packs.html:
//     message, loginNote, coins           text areas at the top
//     packTypes, label-standard, label-premium, odds     the choice of pack
//     search                               the "Find a set" box
//     series                               where the set boxes get added
//     reveal, revealTitle, revealHint, packCards, results, summary, gotList,
//     revealAll, openAnother, closeReveal  the pack opening screen

let message = document.getElementById("message");
let loginNote = document.getElementById("loginNote");
let coinsSpan = document.getElementById("coins");
let oddsText = document.getElementById("odds");
let searchBox = document.getElementById("search");
let seriesDiv = document.getElementById("series");

let reveal = document.getElementById("reveal");
let revealTitle = document.getElementById("revealTitle");
let revealHint = document.getElementById("revealHint");
let packCardsDiv = document.getElementById("packCards");
let resultsDiv = document.getElementById("results");
let summary = document.getElementById("summary");
let gotList = document.getElementById("gotList");
let revealAllButton = document.getElementById("revealAll");
let openAnotherButton = document.getElementById("openAnother");
let closeButton = document.getElementById("closeReveal");

// What the page remembers while it is open
let packTypes = {};           // from the server: { standard: { price: 50, odds: {...} }, premium: {...} }
let selectedType = "standard";
let coins = null;             // null means nobody is logged in
let buyButtons = [];          // every Buy button on the page, so we can change them all at once
let buying = false;          // true while a purchase is happening, so a double click cannot buy twice
let lastSet = null;           // the set of the pack that was just opened, for "Open another"
let currentCards = [];        // the 5 cards on the pack opening screen
let flippedCount = 0;         // how many of them are flipped over

// The tiers from lowest to highest, with the words to show for them
let tierNames = ["common", "uncommon", "rare", "ultra", "legendary"];
let tierLabels = {
    common: "Common",
    uncommon: "Uncommon",
    rare: "Rare",
    ultra: "Ultra",
    legendary: "Legendary"
};

// Shows a message at the top. Red for a problem, black for everything else.
function showMessage(text, isError) {
    if (isError) {
        message.style.color = "red";
    } else {
        message.style.color = "black";
    }
    message.textContent = text;
}

// ---------- the choice of pack, and the Buy buttons ----------

// Writes the prices on the two pack choices and the odds under them
function showPackTypes() {
    for (let type in packTypes) {
        let label = document.getElementById("label-" + type);
        if (label) {
            let name = type.charAt(0).toUpperCase() + type.slice(1);
            label.textContent = name + " pack: " + packTypes[type].price + " coins, " + packTypes[type].cardCount + " cards";
        }
    }
    showOdds();
}

// Writes the chances for the chosen pack, like "Common 60% - Uncommon 25% - ..."
function showOdds() {
    let pack = packTypes[selectedType];
    if (!pack) {
        return;
    }

    let parts = [];
    for (let tier of tierNames) {
        parts.push(tierLabels[tier] + " " + pack.odds[tier] + "%");
    }
    oddsText.textContent = "Chance for each card: " + parts.join(" - ");
}

// Sets the text on every Buy button, and turns off the ones that cannot be used right now
// (nobody logged in, not enough coins, or a purchase in progress).
function updateButtons() {
    let pack = packTypes[selectedType];
    if (!pack) {
        return;
    }

    for (let button of buyButtons) {
        button.textContent = "Buy for " + pack.price + " coins";
        button.disabled = (coins === null || coins < pack.price || buying);
    }

    // The "Open another" button on the pack opening screen follows the same rule
    openAnotherButton.textContent = "Open another (" + pack.price + " coins)";
    openAnotherButton.disabled = (coins === null || coins < pack.price || buying);
}

// When a radio button is clicked, remember which pack was chosen
for (let radio of document.querySelectorAll("input[name='packType']")) {
    radio.addEventListener("change", () => {
        selectedType = radio.value;
        showOdds();
        updateButtons();
    });
}

// ---------- the sets ----------

// Finds the box where a set belongs, which is the box of its series. The first time a series
// shows up there is no box yet, so this makes one (the same idea as market.js).
function getSeriesRow(serieId, serieName) {
    let row = document.getElementById("sets-" + serieId);
    if (row) {
        return row;
    }

    let section = document.createElement("section");

    // textContent (not innerHTML) so a weird name can never be treated as HTML
    let heading = document.createElement("h2");
    heading.textContent = serieName;
    section.appendChild(heading);

    row = document.createElement("div");
    row.id = "sets-" + serieId;
    row.className = "sets";
    section.appendChild(row);

    seriesDiv.appendChild(section);
    return row;
}

// Makes the box for one set: logo, name, number of cards, a link to browse it, and a Buy button.
// set looks like { id: "base1", name: "Base Set", logo: "https://...webp", serieId: "base", serie: "Base" }
function addSet(set, cardCount) {
    let box = document.createElement("div");
    box.id = "pack-" + set.id;
    // saved in lowercase so searching is quick
    box.dataset.name = set.name.toLowerCase();

    if (set.logo) {
        let logo = document.createElement("img");
        logo.src = set.logo;
        logo.alt = set.name + " logo";
        logo.height = 60;
        logo.addEventListener("error", () => {
            logo.style.display = "none";
        });
        box.appendChild(logo);
    }

    let name = document.createElement("h3");
    name.textContent = set.name;
    box.appendChild(name);

    let count = document.createElement("p");
    count.textContent = cardCount + " cards";
    box.appendChild(count);

    // a small link to look at the cards of the set before buying
    let browse = document.createElement("a");
    browse.className = "browse";
    browse.href = "/set/" + encodeURIComponent(set.id);
    browse.textContent = "Browse cards";
    box.appendChild(browse);

    let button = document.createElement("button");
    button.addEventListener("click", () => {
        buyPack(set.id, set.name);
    });
    box.appendChild(button);
    buyButtons.push(button);

    getSeriesRow(set.serieId, set.serie).appendChild(box);
}

// Builds every set box.
// options.sets is the list of sets that can be bought (only ids and card counts).
// allSets is the list from /sets, which has the names and logos, and is in series order.
function showSets(options, allSets) {
    // quick lookup: card count by set id
    let cardCounts = {};
    for (let set of options.sets) {
        cardCounts[set.id] = set.cardCount;
    }

    let shown = 0;

    // Go through the full list so sets come out in series order, but only show the ones for sale
    for (let set of allSets) {
        if (cardCounts[set.id] !== undefined) {
            addSet(set, cardCounts[set.id]);
            delete cardCounts[set.id];
            shown = shown + 1;
        }
    }

    // Anything left for sale that /sets did not know about still gets a box, under "Other sets"
    for (let id in cardCounts) {
        addSet({ id: id, name: id, serieId: "other", serie: "Other sets" }, cardCounts[id]);
        shown = shown + 1;
    }

    return shown;
}

// "Find a set": hides the set boxes whose name does not contain what was typed,
// and hides a whole series if none of its sets match.
searchBox.addEventListener("input", () => {
    let search = searchBox.value.trim().toLowerCase();
    let anyShown = false;

    for (let section of seriesDiv.children) {
        let visibleInSection = 0;

        for (let box of section.querySelectorAll(".sets > div")) {
            if (box.dataset.name.includes(search)) {
                box.hidden = false;
                visibleInSection = visibleInSection + 1;
            } else {
                box.hidden = true;
            }
        }

        section.hidden = (visibleInSection === 0);
        if (visibleInSection > 0) {
            anyShown = true;
        }
    }

    if (anyShown) {
        showMessage(buyButtons.length + " sets available as packs", false);
    } else {
        showMessage("No sets match that search", false);
    }
});

// ---------- who is logged in ----------

// Asks the server who is logged in and how many coins they have
function loadCoins() {
    return fetch("/me").then(async (response) => {
        if (!response.ok) {
            // 403: nobody is logged in
            coins = null;
            coinsSpan.textContent = "-";
            loginNote.hidden = false;
        } else {
            const user = await response.json();
            coins = user.coins;
            coinsSpan.textContent = coins;
            loginNote.hidden = true;
        }
        updateButtons();
    });
}

// ---------- buying a pack ----------

// Asks the server to open a pack of this set, then shows the cards it got.
function buyPack(setId, setName) {
    // already in the middle of a purchase
    if (buying) {
        return;
    }
    buying = true;
    updateButtons();
    showMessage("Opening pack...", false);

    fetch("/packs/buy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ setId: setId, packType: selectedType })
    }).then(async (response) => {
        buying = false;

        if (!response.ok) {
            updateButtons();
            return response.text().then((text) => {
                if (response.status === 403) {
                    text = "Please log in to buy packs";
                }
                showMessage(text, true);
            });
        }

        const data = await response.json();

        // The server took the coins, so show the new balance
        coins = data.coins;
        coinsSpan.textContent = coins;
        updateButtons();
        showMessage("", false);

        lastSet = { id: setId, name: setName };
        showReveal(data.cards, setName);
    }).catch((error) => {
        // fetch itself failed, so there was no answer from our server at all
        buying = false;
        updateButtons();
        showMessage("Bad request", true);
        console.log(error);
    });
}

// ---------- the pack opening screen ----------

// Makes one face-down card. It is a button, so the keyboard works too.
// card looks like { id, name, localId, rarity, tier, image, copies }
function makeCard(card, position) {
    let button = document.createElement("button");
    button.className = "pack-card";
    // The tier is only used by packs.css for the hover glow (and for the border after flipping)
    button.dataset.tier = card.tier;
    button.setAttribute("aria-label", "Card " + position + " of " + currentCards.length + ", face down. Press to flip it.");

    let inner = document.createElement("div");
    inner.className = "inner";

    // the face-down side. packs.css draws it, so nothing goes inside
    let back = document.createElement("div");
    back.className = "back";
    inner.appendChild(back);

    // the face-up side
    let front = document.createElement("div");
    front.className = "front";

    // The picture. If the card has none, or it does not load, show the name in its place.
    let noImage = document.createElement("div");
    noImage.className = "noimage";
    noImage.textContent = card.name;

    if (card.image) {
        let picture = document.createElement("img");
        picture.src = card.image;
        picture.alt = card.name;
        picture.addEventListener("error", () => {
            picture.replaceWith(noImage);
        });
        front.appendChild(picture);
    } else {
        front.appendChild(noImage);
    }

    // name, number and rarity under the picture
    let info = document.createElement("div");
    info.className = "info";
    let cardName = document.createElement("strong");
    cardName.textContent = card.name;
    info.appendChild(cardName);
    let details = document.createElement("span");
    details.textContent = "#" + card.localId + " - " + card.rarity;
    info.appendChild(details);
    front.appendChild(info);

    // NEW if this is the first copy, otherwise how many copies you own now
    let badge = document.createElement("span");
    badge.className = "badge";
    if (card.copies === 1) {
        badge.textContent = "NEW";
    } else {
        badge.className = "badge copies";
        badge.textContent = "x" + card.copies;
    }
    front.appendChild(badge);

    inner.appendChild(front);
    button.appendChild(inner);

    button.addEventListener("click", () => {
        flipCard(button, card);
    });

    return button;
}

// Turns one card face up
function flipCard(button, card) {
    // already flipped
    if (button.classList.contains("flipped")) {
        return;
    }

    button.classList.add("flipped");
    button.setAttribute("aria-label", card.name + ", " + card.rarity + ", number " + card.localId);
    flippedCount = flippedCount + 1;

    // That was the last one
    if (flippedCount === currentCards.length) {
        showResults();
    }
}

// Shows the pack opening screen with the 5 face-down cards
function showReveal(cards, setName) {
    currentCards = cards;
    flippedCount = 0;

    revealTitle.textContent = setName + " pack";
    revealHint.textContent = "Click a card to flip it over.";
    packCardsDiv.textContent = "";          // empties out the cards from the last pack
    resultsDiv.hidden = true;
    gotList.textContent = "";
    openAnotherButton.hidden = true;
    revealAllButton.hidden = false;
    revealAllButton.disabled = false;

    for (let i = 0; i < cards.length; i++) {
        packCardsDiv.appendChild(makeCard(cards[i], i + 1));
    }

    reveal.hidden = false;
    document.body.classList.add("no-scroll");

    // lets the keyboard start on the first card
    packCardsDiv.firstChild.focus();
}

// Shown after all 5 cards are flipped: how many are new, the best card, and links to each card
function showResults() {
    let newCards = 0;
    let best = currentCards[0];

    for (let card of currentCards) {
        if (card.copies === 1) {
            newCards = newCards + 1;
        }
        // the card with the highest tier is the best pull
        if (tierNames.indexOf(card.tier) > tierNames.indexOf(best.tier)) {
            best = card;
        }
    }

    // a card is a duplicate if you owned a copy before it (or got another copy earlier in this same pack)
    let duplicates = currentCards.length - newCards;
    let duplicateWord = " duplicates";
    if (duplicates === 1) {
        duplicateWord = " duplicate";
    }
    summary.textContent = newCards + " new, " + duplicates + duplicateWord + ". Best pull: " + best.name + " (" + tierLabels[best.tier] + ")";

    gotList.textContent = "";
    for (let card of currentCards) {
        let item = document.createElement("li");
        let link = document.createElement("a");
        link.href = "/card/" + encodeURIComponent(card.id);
        link.textContent = card.name;
        item.appendChild(link);
        item.appendChild(document.createTextNode(" - " + card.rarity));
        gotList.appendChild(item);
    }

    resultsDiv.hidden = false;
    revealHint.textContent = "These cards are now in your collection.";
    revealAllButton.hidden = true;
    openAnotherButton.hidden = false;
    updateButtons();
}

// "Reveal all": flips the cards that are still face down, one after another
revealAllButton.addEventListener("click", () => {
    revealAllButton.disabled = true;

    let waiting = 0;
    for (let i = 0; i < currentCards.length; i++) {
        let button = packCardsDiv.children[i];
        if (!button.classList.contains("flipped")) {
            setTimeout(() => {
                flipCard(button, currentCards[i]);
            }, waiting * 250);
            waiting = waiting + 1;
        }
    }
});

// "Open another": buys the same kind of pack from the same set
openAnotherButton.addEventListener("click", () => {
    closeReveal();
    buyPack(lastSet.id, lastSet.name);
});

function closeReveal() {
    reveal.hidden = true;
    document.body.classList.remove("no-scroll");

    // Closing before flipping everything is fine: the cards are already saved
    if (currentCards.length > 0 && flippedCount < currentCards.length) {
        showMessage("Your pack was opened, and its cards are in your collection.", false);
    }
}

closeButton.addEventListener("click", closeReveal);

// The Escape key closes the pack opening screen too
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !reveal.hidden) {
        closeReveal();
    }
});

// ---------- start ----------

// This runs as soon as the page loads. Ask for the packs and the sets at the same time.
Promise.all([fetch("/packs/options"), fetch("/sets")]).then(async (responses) => {
    let optionsResponse = responses[0];
    let setsResponse = responses[1];

    if (!optionsResponse.ok) {
        return optionsResponse.text().then((text) => {
            showMessage(text, true);
        });
    }
    const options = await optionsResponse.json();
    packTypes = options.packTypes;

    // If the names and logos could not be loaded (TCGdex down), the sets still show, with their ids as names
    let allSets = [];
    if (setsResponse.ok) {
        allSets = await setsResponse.json();
    }

    let shown = showSets(options, allSets);
    showPackTypes();

    if (setsResponse.ok) {
        showMessage(shown + " sets available as packs", false);
    } else {
        showMessage(shown + " sets available as packs (set names could not be loaded)", false);
    }

    // finally, find out who is logged in. This also turns the Buy buttons on.
    return loadCoins();
}).catch((error) => {
    showMessage("Bad request", true);
    console.log(error);
});
