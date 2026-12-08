// for profile.html
//
// A player's profile. The player is named in the address: profile.html?user=zach
// What this file does:
//   1. Shows the name, the followers and who they are following (GET /profile/:username).
//   2. Shows a Follow / Unfollow button to logged in visitors (never on their own profile).
//   3. Has three tabs: Display, Collection (their best cards) and Trades (their trade posts).

// The name in the address, like ?user=zach. If there is none, use the name saved when this tab logged in.
// (sessionStorage only remembers the name for this fallback. The server never trusts it.)
const username =
    new URLSearchParams(window.location.search).get("user") || sessionStorage.getItem("username");

const name = document.getElementById("name");
const followers = document.getElementById("followers");
const following = document.getElementById("following");
const errorMessage = document.getElementById("error");

const followUnfollowButton = document.getElementById("followUnfollow");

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

        showCollection(data.username);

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
const collection = document.getElementById("collection");

const trades = document.getElementById("trades");
const tradePostsContainer = document.getElementById("tradePosts");

// Hides all three tabs, then shows the one that was picked
function showTab(selectedTab) {
    display.style.display = "none";
    collection.style.display = "none";
    trades.style.display = "none";

    selectedTab.style.display = "block";
}

displayTab.addEventListener("click", () => {
    showTab(display);
});

collectionTab.addEventListener("click", () => {
    showTab(collection);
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


// ---------- the collection tab ----------

// Shows how many cards the player owns, their best 5 cards, and a link to the full collection page.
// Called from the success part of the profile request above, with the name of the profile being shown.
function showCollection(username) {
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

        // The totals: "total" counts every copy, "different" counts each card once
        collectionCounts.textContent = `${data.total} cards, ${data.unique} different`;
        collectionLink.href = `/collection/${encodeURIComponent(username)}`;
        collectionLink.hidden = false;

        // The best cards: highest tier first, and only the first 5 of them
        const best = data.cards.slice();
        best.sort((a, b) => tierNames.indexOf(b.tier) - tierNames.indexOf(a.tier));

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
