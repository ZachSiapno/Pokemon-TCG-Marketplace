const username =
    new URLSearchParams(window.location.search).get("user") ||
    sessionStorage.getItem("username");

const name = document.getElementById("name");
const followers = document.getElementById("followers");
const following = document.getElementById("following");
const errorMessage = document.getElementById("error");

const followUnfollowButton = document.getElementById("followUnfollow");

// Where the Collection tab and the "View full collection" button go.
// Someone else's profile goes to /collection/their-name. loadProfile() changes it to plain /collection
// when this is your own profile, because /collection shows YOUR cards.
let collectionAddress = "/collection";
if (username) {
    collectionAddress = "/collection/" + encodeURIComponent(username);
}

// ---------- the profile ----------

if (!username) {
    errorMessage.style.color = "black";
    errorMessage.textContent = "Log in to see your profile.";
} else {
    loadProfile();
}

// GET USER DETAILS
function loadProfile() {
    fetch(`/profile/${encodeURIComponent(username)}`)
    .then(async (response) => {

        errorMessage.style.color = "black";

        if (!response.ok) {
            errorMessage.style.color = "red";

            return response.text().then((text) => {
                errorMessage.textContent = text;
            });
        }

        const data = await response.json();

        name.textContent = data.username;
        followers.textContent =
            `${data.followerCount} Followers`;
        following.textContent =
            `${data.followingCount} Following`;

        // On your own profile the full collection is at /collection
        if (data.isMe) {
            collectionAddress = "/collection";
        }
        showCollection(data.username, data.isMe);

        // FOLLOW/UNFOLLOW BUTTON
        // The server says whether the visitor is logged in and whether this is their own profile.
        // The follow itself is checked again by the server, so hiding the button is only for looks.
        if (data.loggedIn && !data.isMe) {
            const followButton = document.createElement("button");
            followButton.textContent = data.isFollowing ? "Unfollow" : "Follow";

            followUnfollowButton.append(followButton);

            followButton.addEventListener("click", async () => {
                const route = data.isFollowing ? "/unfollow" : "/follow";

                // Only the other player's id is sent. Who is clicking comes from the login cookie.
                const response = await fetch(route, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        following_id: data.id
                    })
                });

                if (response.ok) {
                    data.isFollowing = !data.isFollowing;

                    followButton.textContent = data.isFollowing ? "Unfollow" : "Follow";

                    // update the follower number to match, without asking the server again
                    const count = parseInt(followers.textContent) + (data.isFollowing ? 1 : -1);
                    followers.textContent = `${count} Followers`;
                }
            });
        }
    })
    .catch((error) => {
        console.log(error);
        errorMessage.textContent = "Failed to load profile";
    });
}


// ---------- the tabs ----------

const displayTab = document.getElementById("displayTab");
const collectionTab = document.getElementById("collectionTab");
const tradesTab = document.getElementById("tradesTab");

// The three boxes (panels) that the tabs switch between
const display = document.getElementById("display");
const collection = document.getElementById("collection");
const trades = document.getElementById("trades");
const tradePostsContainer = document.getElementById("tradePosts");

// Hides all three panels, then shows the one that was picked.
// The picked tab's button also gets the "active" class, so it looks selected.
function showTab(selectedPanel, selectedButton) {
    display.style.display = "none";
    collection.style.display = "none";
    trades.style.display = "none";
    selectedPanel.style.display = "block";

    displayTab.classList.remove("active");
    collectionTab.classList.remove("active");
    tradesTab.classList.remove("active");
    selectedButton.classList.add("active");
}

displayTab.addEventListener("click", () => {
    showTab(display, displayTab);
});

// The best cards are already loaded (showCollection runs when the page loads), so this only shows them again
collectionTab.addEventListener("click", () => {
    showTab(collection, collectionTab);
});

tradesTab.addEventListener("click", async () => {
    showTab(trades, tradesTab);

    if (!username) {
        return;
    }

    try {
        const response = await fetch(`/users/${encodeURIComponent(username)}/trades`);

        if (!response.ok) {
            throw new Error("Failed to load trades");
        }

        const tradePosts = await response.json();

        tradePostsContainer.textContent = "";

        if (tradePosts.length === 0) {
            tradePostsContainer.textContent = "No trade posts yet.";
            return;
        }

        tradePosts.forEach(post => {
            tradePostsContainer.appendChild(makeTradePost(post));
        });

    } catch (error) {
        console.error(error);
        tradePostsContainer.textContent = "Failed to load trade posts.";
    }
});


// ---------- the collection preview ----------

// Shows how many cards the player owns, their best 5 cards, and a button to the full collection page.
// Called from the success part of the profile request above.
// "isMe" is true when this is the logged in visitor's own profile.
function showCollection(username, isMe) {
    const collectionCounts = document.getElementById("collectionCounts");
    const collectionPreview = document.getElementById("collectionPreview");
    const collectionLink = document.getElementById("collectionLink");

    // The tiers from lowest to highest
    const tierNames = ["common", "uncommon", "rare", "ultra", "legendary"];

    fetch(`/users/${encodeURIComponent(username)}/collection`)
    .then(async (response) => {
        // The rest of the profile still works if this fails
        if (!response.ok) {
            collectionCounts.textContent = "Could not load the collection.";
            return;
        }

        const data = await response.json();

        // A player with no cards has nothing to preview
        if (data.cards.length === 0) {
            collectionCounts.textContent = "No cards yet.";

            // on your own profile, point at the shop. On someone else's there is nothing to link to.
            if (isMe) {
                collectionLink.href = "/packs";
                collectionLink.textContent = "Buy your first pack";
                collectionLink.hidden = false;
            }
            return;
        }

        // The totals: "total" counts every copy, "different" counts each card once
        collectionCounts.textContent = `${data.total} cards, ${data.unique} different`;

        collectionLink.href = collectionAddress;
        collectionLink.hidden = false;

        // The best cards: highest tier first (legendary, ultra, rare, uncommon, common).
        // Cards of the same tier go in alphabetical order, so the order is always the same.
        // Only the first 5 are shown.
        const best = data.cards.slice();
        best.sort((a, b) => {
            const difference = tierNames.indexOf(b.tier) - tierNames.indexOf(a.tier);
            if (difference !== 0) {
                return difference;
            }
            return a.name.localeCompare(b.name);
        });

        collectionPreview.textContent = "";
        for (const card of best.slice(0, 5)) {
            const link = document.createElement("a");
            link.className = "preview-card";
            link.href = `/card/${encodeURIComponent(card.id)}`;
            link.dataset.tier = card.tier;

            // The name is shown instead of the picture if the card has none or it does not load
            const nameBox = document.createElement("div");
            nameBox.className = "preview-name";
            nameBox.textContent = card.name;

            if (card.image) {
                const picture = document.createElement("img");
                picture.src = card.image;
                picture.alt = card.name;
                picture.addEventListener("error", () => {
                    picture.replaceWith(nameBox);
                });
                link.appendChild(picture);
            } else {
                link.appendChild(nameBox);
            }

            collectionPreview.appendChild(link);
        }
    })
    .catch((error) => {
        console.log(error);
        collectionCounts.textContent = "Could not load the collection.";
    });
}


// ---------- the pack history ("Pack history" tab) ----------

// Shows the packs this player opened, newest first. For each pack: what kind, which set, when it was
// opened, and the cards that came out of it (each one links to the card's page, with its rarity color).
// Only the 20 newest are sent by the server.
function loadPackHistory() {
    const packHistory = document.getElementById("packHistory");

    fetch(`/users/${encodeURIComponent(username)}/packs`)
    .then(async (response) => {
        if (!response.ok) {
            packHistory.textContent = "Could not load the pack history.";
            return;
        }

        const openings = await response.json();

        packHistory.textContent = "";

        if (openings.length === 0) {
            packHistory.textContent = "No packs opened yet.";
            return;
        }

        for (const opening of openings) {
            packHistory.appendChild(makePackEntry(opening));
        }

        showSetNamesInHistory();
    })
    .catch((error) => {
        console.log(error);
        packHistory.textContent = "Could not load the pack history.";
    });
}

// Makes the box for one opened pack and gives it back.
function makePackEntry(opening) {
    const entry = document.createElement("div");
    entry.className = "pack-entry";

    // "Standard pack: base1" (the id is swapped for the set's real name a moment later)
    const heading = document.createElement("h3");
    const typeName = opening.packType.charAt(0).toUpperCase() + opening.packType.slice(1);
    const setName = document.createElement("span");
    setName.className = "pack-set";
    setName.dataset.setId = opening.setId;
    setName.textContent = opening.setId;
    heading.append(typeName + " pack: ", setName);
    entry.appendChild(heading);

    const when = document.createElement("small");
    when.textContent = `${new Date(opening.createdAt).toLocaleString()} - ${opening.price} coins`;
    entry.appendChild(when);

    // the cards from this pack, left to right in the order they were in the pack
    const row = document.createElement("div");
    row.className = "pack-cards";
    for (const card of opening.cards) {
        row.appendChild(makePackCard(card));
    }
    entry.appendChild(row);

    return entry;
}

// Makes one small card (a link to the card's page). The same look as the best cards in the collection tab.
function makePackCard(card) {
    const link = document.createElement("a");
    link.className = "preview-card";
    link.href = `/card/${encodeURIComponent(card.id)}`;
    link.dataset.tier = card.tier;

    // The name is shown instead of the picture if the card has none or it does not load
    const nameBox = document.createElement("div");
    nameBox.className = "preview-name";
    nameBox.textContent = card.name;

    if (card.image) {
        const picture = document.createElement("img");
        picture.src = card.image;
        picture.alt = card.name;
        picture.addEventListener("error", () => {
            picture.replaceWith(nameBox);
        });
        link.appendChild(picture);
    } else {
        link.appendChild(nameBox);
    }

    return link;
}

// The history shows set ids (like "base1") first. This asks the server for the real set names
// (GET /sets, the same one the marketplace uses) and swaps them in. If that fails (it needs TCGdex),
// the ids just stay, and the history works fine either way.
function showSetNamesInHistory() {
    fetch("/sets")
    .then(async (response) => {
        if (!response.ok) {
            return;
        }
        const sets = await response.json();

        // A lookup table: nameOf["base1"] is "Base Set"
        const nameOf = {};
        for (const set of sets) {
            nameOf[set.id] = set.name;
        }

        // Go through every set id in the history and replace it with the name, when there is one
        for (const setName of document.querySelectorAll(".pack-set")) {
            if (nameOf[setName.dataset.setId]) {
                setName.textContent = nameOf[setName.dataset.setId];
            }
        }
    })
    .catch((error) => {
        console.log(error);
    });
}


// Makes the box for one trade post and gives it back.
// textContent is used for everything a player typed, so text like <b> or <img ...> is shown as plain text
// and is never run as HTML. (innerHTML would run it.)
function makeTradePost(post) {
    const postDiv = document.createElement("div");
    postDiv.classList.add("trade-post");

    const heading = document.createElement("h3");
    heading.textContent = "Trade Request";
    postDiv.appendChild(heading);

    const text = document.createElement("p");
    text.textContent = post.content;
    postDiv.appendChild(text);

    // the two cards, each with its picture (same look as the home feed)
    postDiv.appendChild(makeCardBox("Offering:", post.trade_offer, post.offer_card_id, post.offer_image));
    postDiv.appendChild(makeCardBox("Looking For:", post.trade_want, post.want_card_id, post.want_image));

    // is the trade still waiting for someone, or has it been accepted?
    const status = document.createElement("p");
    if (post.trade_status === "completed") {
        status.textContent = "Status: Completed";
    } else {
        status.textContent = "Status: Open";
    }
    postDiv.appendChild(status);

    const when = document.createElement("small");
    when.textContent = new Date(post.created_at).toLocaleString();
    postDiv.appendChild(when);

    return postDiv;
}


// Makes one "Offering:" or "Looking For:" box: the label, the card picture (a link to the card page) and the card name.
// An old trade with no real card behind it has no id, so it only shows the name.
function makeCardBox(label, name, cardId, image) {
    const box = document.createElement("div");

    const labelText = document.createElement("strong");
    labelText.textContent = label;
    box.appendChild(labelText);

    if (!cardId) {
        const plain = document.createElement("p");
        plain.textContent = name || "Nothing listed";
        box.appendChild(plain);
        return box;
    }

    const link = document.createElement("a");
    link.href = "/card/" + encodeURIComponent(cardId);

    if (image) {
        const picture = document.createElement("img");
        picture.src = image;
        picture.alt = name;
        picture.style.height = "150px";
        picture.style.display = "block";
        // if the picture does not load, the name below is still there
        picture.addEventListener("error", () => {
            picture.remove();
        });
        link.appendChild(picture);
    }

    const nameText = document.createElement("span");
    nameText.textContent = name;
    link.appendChild(nameText);

    box.appendChild(link);
    return box;
}

// ---------- start ----------

// A link can ask for another tab with ?tab=history or ?tab=trades
// (for example profile.html?user=zach&tab=history).
const wantedTab = new URLSearchParams(window.location.search).get("tab");
if (wantedTab === "history") {
    displayTab.click();
} else if (wantedTab === "trades") {
    tradesTab.click();
} else {
    collectionTab.classList.add("active");
}

if (username) {
    loadPackHistory();
} else {
    document.getElementById("packHistory").textContent = "Log in to see your pack history.";
}