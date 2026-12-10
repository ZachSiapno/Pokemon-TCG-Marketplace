// for market.html (the card search at the top of the page)
//
// Searches every card in every set. What this file does:
//   1. Fills the Rarity and Set dropdowns with what is really in our cards table (GET /catalog/filters),
//      and gets the sets' real names from GET /sets (the same route the list of sets below uses).
//   2. Asks our server for the cards that match the boxes (GET /catalog/cards), 60 at a time.
//   3. Shows them in a grid like the collection page, with the same rarity colors.
//   4. While something is filled in, the results replace the list of sets. Clear brings the sets back.
//
// market.js builds the list of sets. This file never touches it, except to hide and show the block around it.
//
// Elements this file needs from market.html:
//     catalogForm, catalogName, catalogTier, catalogRarity, catalogSet, catalogSort, catalogClear   the boxes
//     catalogMessage, catalogGrid, catalogMore   the line of text, the cards, and the "Show more" button
//     browse   the block that holds the list of sets

let catalogForm = document.getElementById("catalogForm");
let catalogName = document.getElementById("catalogName");
let catalogTier = document.getElementById("catalogTier");
let catalogRarity = document.getElementById("catalogRarity");
let catalogSet = document.getElementById("catalogSet");
let catalogSort = document.getElementById("catalogSort");
let catalogClear = document.getElementById("catalogClear");
let catalogMessage = document.getElementById("catalogMessage");
let catalogGrid = document.getElementById("catalogGrid");
let catalogMore = document.getElementById("catalogMore");
let browse = document.getElementById("browse");

// What the search remembers while the page is open
let catalogPage = 1;          // which batch of 60 cards was loaded last
let catalogTotal = 0;         // how many cards match in all (the server tells us)
let catalogShown = 0;         // how many cards are on the screen now
let searchNumber = 0;         // goes up by one for every search, see runSearch()
let typingTimer = null;       // the timer that waits for the visitor to stop typing
let setNames = {};            // set id -> set name, for example setNames["base1"] is "Base Set"

// Shows a line of text under the boxes. Red for a problem, black for everything else.
function showCatalogMessage(text, isError) {
    if (isError) {
        catalogMessage.style.color = "red";
    } else {
        catalogMessage.style.color = "black";
    }
    catalogMessage.textContent = text;
}

// Is anything filled in? (Sort does not count, because sorting alone does not narrow anything down.)
// When nothing is, the page shows the list of sets instead of search results.
function isSearching() {
    return catalogName.value.trim() !== "" || catalogTier.value !== "" ||
        catalogRarity.value !== "" || catalogSet.value !== "";
}

// The text to show for a set: its real name if we know it, otherwise its id (like "base1")
function setLabel(setId) {
    if (setNames[setId]) {
        return setNames[setId];
    }
    return setId;
}

// ---------- the dropdowns ----------

// Adds a choice to a dropdown. "value" is what gets sent to the server, "text" is what the visitor sees.
function addChoice(dropdown, value, text) {
    let option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    dropdown.appendChild(option);
}

// Writes the real set names into everything that shows a set: the Set dropdown and the cards on the screen.
// Called when the names arrive from /sets. Until then (or if /sets fails because TCGdex is down) the ids show.
function showSetNames() {
    for (let option of catalogSet.options) {
        if (option.value !== "") {
            option.textContent = setLabel(option.value) + " (" + option.dataset.count + ")";
        }
    }

    // each card on the screen has a small text with its set, marked with the set's id
    for (let label of catalogGrid.querySelectorAll(".set-label")) {
        label.textContent = setLabel(label.dataset.set);
    }
}

// Fills the Rarity and Set dropdowns from what is in the database, and then asks for the set names.
function loadOptions() {
    fetch("/catalog/filters").then(async (response) => {
        if (!response.ok) {
            return;      // the search still works, the dropdowns just stay short
        }
        let filters = await response.json();

        for (let item of filters.rarities) {
            addChoice(catalogRarity, item.rarity, item.rarity + " (" + item.count + ")");
        }
        for (let item of filters.sets) {
            addChoice(catalogSet, item.id, item.id + " (" + item.count + ")");
            // remember the count, so showSetNames() can write it back next to the real name
            catalogSet.lastChild.dataset.count = item.count;
        }

        // Now the real names. They need TCGdex, so they can fail, and then the ids stay.
        return fetch("/sets").then(async (setsResponse) => {
            if (!setsResponse.ok) {
                return;
            }
            let sets = await setsResponse.json();
            for (let set of sets) {
                setNames[set.id] = set.name;
            }
            showSetNames();
        });
    }).catch((error) => {
        console.log(error);
    });
}

// ---------- the results ----------

// Makes the box for one card and gives it back (the caller adds it to the page).
// "card" is one entry from the server: { id, name, localId, rarity, tier, image, setId }
function makeCatalogCard(card) {
    // The whole box is a link to the card's page
    let box = document.createElement("a");
    box.className = "catalog-card";
    box.href = "/card/" + encodeURIComponent(card.id);
    box.dataset.tier = card.tier;      // market.css reads this to color the border

    // What to show in place of the picture when a card has no picture, or the picture does not load
    let noImage = document.createElement("div");
    noImage.className = "noimage";
    noImage.textContent = card.name;

    if (card.image) {
        let picture = document.createElement("img");
        picture.src = card.image;
        picture.alt = card.name;
        picture.loading = "lazy";      // the browser only loads pictures that are close to the screen
        picture.addEventListener("error", () => {
            picture.replaceWith(noImage);
        });
        box.appendChild(picture);
    } else {
        box.appendChild(noImage);
    }

    // The text under the picture: the name, then "#number - rarity", then the set
    let info = document.createElement("div");
    info.className = "info";

    let cardName = document.createElement("strong");
    cardName.textContent = card.name;
    info.appendChild(cardName);

    let details = document.createElement("span");
    details.textContent = "#" + card.localId + " - " + card.rarity;
    info.appendChild(details);

    let setText = document.createElement("span");
    setText.className = "set-label";
    setText.dataset.set = card.setId;      // so showSetNames() can swap in the real name later
    setText.textContent = setLabel(card.setId);
    info.appendChild(setText);

    box.appendChild(info);
    return box;
}

// Makes the address to ask the server, from what is in the boxes.
// URLSearchParams writes "?name=...&tier=..." and takes care of spaces and special characters.
// Boxes that are empty are left out.
function makeAddress(page) {
    let params = new URLSearchParams();

    if (catalogName.value.trim() !== "") {
        params.set("name", catalogName.value.trim());
    }
    if (catalogTier.value !== "") {
        params.set("tier", catalogTier.value);
    }
    if (catalogRarity.value !== "") {
        params.set("rarity", catalogRarity.value);
    }
    if (catalogSet.value !== "") {
        params.set("set", catalogSet.value);
    }
    params.set("sort", catalogSort.value);
    params.set("page", page);

    return "/catalog/cards?" + params.toString();
}

// The line under the boxes, and the "Show more" button, for what is on the screen now
function updateCounts() {
    if (catalogTotal === 0) {
        showCatalogMessage("No cards match that search.", false);
    } else if (catalogShown < catalogTotal) {
        showCatalogMessage("Showing " + catalogShown + " of " + catalogTotal + " cards", false);
    } else if (catalogTotal === 1) {
        showCatalogMessage("Found 1 card", false);
    } else {
        showCatalogMessage("Found " + catalogTotal + " cards", false);
    }

    // there is more to show only if some of the matching cards are not on the screen yet
    catalogMore.hidden = catalogShown >= catalogTotal;
}

// Asks the server for one batch of cards.
// With page 1 the grid is emptied first (a new search). With a later page the cards are added after the ones already there.
function loadCards(page) {
    // Every search gets a number. If the visitor types again before the answer to an earlier search
    // arrives, that old answer is thrown away when it does arrive, so it can't overwrite the newer one.
    searchNumber = searchNumber + 1;
    let thisSearch = searchNumber;

    catalogMore.disabled = true;

    return fetch(makeAddress(page)).then(async (response) => {
        if (thisSearch !== searchNumber) {
            return;      // a newer search was started, this answer is out of date
        }

        if (!response.ok) {
            showCatalogMessage(await response.text(), true);
            catalogMore.hidden = true;
            return;
        }

        let data = await response.json();
        if (thisSearch !== searchNumber) {
            return;
        }

        if (page === 1) {
            catalogGrid.textContent = "";
            catalogShown = 0;
        }

        for (let card of data.cards) {
            catalogGrid.appendChild(makeCatalogCard(card));
        }

        catalogPage = page;
        catalogTotal = data.total;
        catalogShown = catalogShown + data.cards.length;
        updateCounts();
    }).catch((error) => {
        console.log(error);
        if (thisSearch === searchNumber) {
            showCatalogMessage("Could not reach the server. Try again.", true);
        }
    }).finally(() => {
        catalogMore.disabled = false;
    });
}

// Runs when anything in the boxes changed: shows the results, or goes back to the list of sets
function refresh() {
    if (!isSearching()) {
        // Nothing filled in: bring back the sets, and drop the old results
        searchNumber = searchNumber + 1;      // so an answer still on its way is ignored
        browse.hidden = false;
        catalogGrid.textContent = "";
        catalogMore.hidden = true;
        showCatalogMessage("Type a card name or pick a rarity to search every card, or browse the sets below.", false);
        return;
    }

    browse.hidden = true;
    loadCards(1);
}

// ---------- reacting to the boxes ----------

// Typing: wait until the visitor stops for a moment (300 milliseconds) before searching,
// so that typing "greninja" asks the server once and not nine times.
catalogName.addEventListener("input", () => {
    clearTimeout(typingTimer);
    typingTimer = setTimeout(refresh, 300);
});

// The dropdowns search right away
catalogTier.addEventListener("change", refresh);
catalogRarity.addEventListener("change", refresh);
catalogSet.addEventListener("change", refresh);
catalogSort.addEventListener("change", refresh);

// Enter in the name box sends the form. Search right away, and don't reload the page.
catalogForm.addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(typingTimer);
    refresh();
});

// "Show more cards": load the next batch of 60 under the ones already there
catalogMore.addEventListener("click", () => {
    loadCards(catalogPage + 1);
});

// Clear: put every box back to how it started
catalogClear.addEventListener("click", () => {
    clearTimeout(typingTimer);
    catalogName.value = "";
    catalogTier.value = "";
    catalogRarity.value = "";
    catalogSet.value = "";
    catalogSort.value = "name";
    refresh();
});

// ---------- start ----------

// Runs when the page loads: fill the dropdowns, and show the starting line of text
loadOptions();
refresh();