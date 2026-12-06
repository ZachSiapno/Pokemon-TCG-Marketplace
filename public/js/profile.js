const userId = Number(sessionStorage.getItem("userId")); // NOTE: USE TO CHECK IF YOUR PROFILE OR OTHER PROFILE LATER
const username =
    new URLSearchParams(window.location.search).get("user") ||
    sessionStorage.getItem("username");

const name = document.getElementById("name");
const followers = document.getElementById("followers");
const following = document.getElementById("following");
const errorMessage = document.getElementById("error");

const followUnfollowButton = document.getElementById("followUnfollow");

// GET USER DETAILS
fetch(`/profile/${username}?viewerId=${userId}`)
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
    if (data.id !== userId) {
        const followButton = document.createElement("button");
        followButton.textContent = data.isFollowing ? "Unfollow" : "Follow";

        followUnfollowButton.append(followButton);

        followButton.addEventListener("click", async () => {
            const route = data.isFollowing ? "/unfollow" : "/follow";

            const response = await fetch(route, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    follower_id: userId,
                    following_id: data.id
                })
            });

            if (response.ok) {
                data.isFollowing = !data.isFollowing;

                followButton.textContent = data.isFollowing ? "Unfollow" : "Follow";
            }
        });
    }
})
.catch((error) => {
    console.log(error);
    errorMessage.textContent = "Failed to load profile";
});


// TABS

const displayTab = document.getElementById("displayTab");
const collectionTab = document.getElementById("collectionTab");
const tradesTab = document.getElementById("tradesTab");

const display = document.getElementById("display");
const collection = document.getElementById("collection");

const trades = document.getElementById("trades");
const tradePostsContainer = document.getElementById("tradePosts");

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

    try {
        const response = await fetch(`/users/${username}/trades`);

        if (!response.ok) {
            throw new Error("Failed to load trades");
        }

        const tradePosts = await response.json();

        tradePostsContainer.innerHTML = "";

        if (tradePosts.length === 0) {
            tradePostsContainer.innerHTML = "<p>No trade posts yet.</p>";
            return;
        }

        tradePosts.forEach(post => {
            const postDiv = document.createElement("div");

            postDiv.classList.add("trade-post");

            postDiv.innerHTML = `
                <h3>Trade Request</h3>

                <p>${post.content}</p>

                <strong>Offering:</strong>
                <p>${post.trade_offer || "Nothing listed"}</p>

                <strong>Looking For:</strong>
                <p>${post.trade_want || "Nothing listed"}</p>

                <small>
                    ${new Date(post.created_at).toLocaleString()}
                </small>
            `;

            tradePostsContainer.appendChild(postDiv);
        });

    } catch (error) {
        console.error(error);
        tradePostsContainer.innerHTML = "<p>Failed to load trade posts.</p>";
    }
});



// COLLECTION----
// Shows how many cards the player owns, their best 5 cards, and a link to the full collection page.
// Called from the success part of the profile request above, with the name of the profile being shown.
function showCollection(username) {
    const collectionDiv = document.getElementById("collection");
    const collectionCounts = document.getElementById("collectionCounts");
    const collectionPreview = document.getElementById("collectionPreview");
    const collectionLink = document.getElementById("collectionLink");

    // The tiers from lowest to highest
    const tierNames = ["common", "uncommon", "rare", "ultra", "legendary"];

    fetch(`/users/${encodeURIComponent(username)}/collection`)
    .then(async (response) => {
        // The rest of the profile still works if this fails, so there is nothing to show here
        if (!response.ok) {
            return;
        }

        const data = await response.json();

        collectionDiv.hidden = false;
        collectionCounts.textContent = `${data.total} cards, ${data.unique} different`;
        collectionLink.href = `/collection/${encodeURIComponent(username)}`;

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
    });
}
