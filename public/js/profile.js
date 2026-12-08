const username =
    new URLSearchParams(window.location.search).get("user") || sessionStorage.getItem("username");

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

const display = document.getElementById("display");

const trades = document.getElementById("trades");
const tradePostsContainer = document.getElementById("tradePosts");

// Hides the tabs, then shows the one that was picked
function showTab(selectedTab) {
    display.style.display = "none";
    trades.style.display = "none";

    selectedTab.style.display = "block";
}

displayTab.addEventListener("click", () => {
    showTab(display);
});

// The collection has its own page, so this tab goes there (the same place as the button in the preview)
collectionTab.addEventListener("click", () => {
    window.location.href = collectionAddress;
});

tradesTab.addEventListener("click", async () => {
    showTab(trades);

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

    const offerLabel = document.createElement("strong");
    offerLabel.textContent = "Offering:";
    postDiv.appendChild(offerLabel);

    const offer = document.createElement("p");
    offer.textContent = post.trade_offer || "Nothing listed";
    postDiv.appendChild(offer);

    const wantLabel = document.createElement("strong");
    wantLabel.textContent = "Looking For:";
    postDiv.appendChild(wantLabel);

    const want = document.createElement("p");
    want.textContent = post.trade_want || "Nothing listed";
    postDiv.appendChild(want);

    const when = document.createElement("small");
    when.textContent = new Date(post.created_at).toLocaleString();
    postDiv.appendChild(when);

    return postDiv;
}


// ---------- the collection preview ----------

// Shows how many cards the player owns, their best 5 cards, and a button to the full collection page.
// Called from the success part of the profile request above.
// "isMe" is true when this is the logged in visitor's own profile.
function showCollection(username, isMe) {
    const collectionDiv = document.getElementById("collection");
    const collectionCounts = document.getElementById("collectionCounts");
    const collectionPreview = document.getElementById("collectionPreview");
    const collectionLink = document.getElementById("collectionLink");

    // The tiers from lowest to highest
    const tierNames = ["common", "uncommon", "rare", "ultra", "legendary"];

    fetch(`/users/${encodeURIComponent(username)}/collection`)
    .then(async (response) => {
        // The rest of the profile still works if this fails
        if (!response.ok) {
            collectionDiv.hidden = false;
            collectionCounts.textContent = "Could not load the collection.";
            return;
        }

        const data = await response.json();

        collectionDiv.hidden = false;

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
        collectionDiv.hidden = false;
        collectionCounts.textContent = "Could not load the collection.";
    });
}
