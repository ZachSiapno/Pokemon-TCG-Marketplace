// ---------- elements ----------
let profileLink = document.getElementById("profileLink");
let postForm = document.getElementById("postForm");
let content = document.getElementById("content");
let postType = document.getElementById("postType");
let tradeFields = document.getElementById("tradeFields");
let offerCard = document.getElementById("offerCard");
let wantSearch = document.getElementById("wantSearch");
let wantResults = document.getElementById("wantResults");
let wantChosen = document.getElementById("wantChosen");
let feedSearch = document.getElementById("feedSearch");
let feedMessage = document.getElementById("feedMessage");
let postsDiv = document.getElementById("posts");

let me = null;           // who is logged in: { id, username, coins }, or null if nobody
let wantCardId = null;   // the card picked in the "card you want" search

// ---------- find out who is logged in ----------
// /me answers with an error when nobody is logged in, which just means me stays null
profileLink.href = `profile.html?user=${sessionStorage.getItem("username")}`;

fetch("/me").then(async (response) => {
    if (response.ok) {
        me = await response.json();
        profileLink.href = `profile.html?user=${me.username}`;
        loadMyCards();
    }
    loadPosts("");
});

// ---------- the trade form ----------
postType.addEventListener("change", () => {
    if (postType.value === "trade") {
        tradeFields.style.display = "block";
    } else {
        tradeFields.style.display = "none";
    }
});

// Fill the "offering" dropdown with the cards the logged in player owns
function loadMyCards() {
    fetch(`/users/${me.username}/collection`).then(async (response) => {
        let data = await response.json();

        for (let card of data.cards) {
            let option = document.createElement("option");
            option.value = card.id;
            option.textContent = `${card.name} (${card.setId} #${card.localId})`;
            offerCard.appendChild(option);
        }
    });
}

// Every time something is typed in "card you want", look up matching cards
wantSearch.addEventListener("input", () => {
    fetch("/cards-search?q=" + encodeURIComponent(wantSearch.value)).then(async (response) => {
        let cards = await response.json();

        wantResults.textContent = "";
        for (let card of cards) {
            let button = document.createElement("button");
            button.type = "button";
            button.textContent = `${card.name} (${card.set_id} #${card.local_id})`;

            // clicking a result picks that card
            button.addEventListener("click", () => {
                wantCardId = card.id;
                wantChosen.textContent = "Looking for: " + button.textContent;
                wantResults.textContent = "";
            });

            wantResults.appendChild(button);
        }
    });
});

postForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    if (me === null) {
        alert("Please log in first.");
        return;
    }

    let endpoint = "/posts";
    let body = { content: content.value };

    if (postType.value === "trade") {
        if (!offerCard.value || !wantCardId) {
            alert("Pick a card to offer and a card you want.");
            return;
        }
        endpoint = "/trade-posts";
        body = {
            content: content.value,
            offerCardId: offerCard.value,
            wantCardId: wantCardId
        };
    }

    const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });

    if (!response.ok) {
        alert(await response.text());
        return;
    }

    // clear the form and reload the feed so the new post shows up
    content.value = "";
    wantCardId = null;
    wantChosen.textContent = "";
    wantSearch.value = "";
    loadPosts(feedSearch.value);
});

// ---------- the feed ----------

// reload the feed every time something is typed in the search bar
feedSearch.addEventListener("input", () => {
    loadPosts(feedSearch.value);
});

function loadPosts(search) {
    fetch("/posts?q=" + encodeURIComponent(search.trim())).then(async (response) => {
        let posts = await response.json();

        postsDiv.textContent = "";

        if (posts.length === 0) {
            feedMessage.textContent = "Nothing found.";
        } else {
            feedMessage.textContent = "";
        }

        for (let post of posts) {
            postsDiv.appendChild(makePost(post));
        }
    }).catch((error) => {
        console.log(error);
        feedMessage.textContent = "Could not load posts.";
    });
}

// Small helper: makes an element like <p> or <h3> with some text in it.
// textContent is used (not innerHTML) so nobody can sneak HTML or scripts into a post.
function makeText(tag, text) {
    let element = document.createElement(tag);
    element.textContent = text;
    return element;
}

// Makes a small box for one card in a trade: the picture with the name under it.
// Clicking it opens the card's page. If the card has no picture (or it is an old text-only trade),
// only the name is shown.
function makeCardBox(label, name, cardId, image) {
    let box = document.createElement("div");
    box.appendChild(makeText("strong", label));

    if (!cardId) {
        // an old trade with no real card behind it
        box.appendChild(makeText("p", name || "Nothing listed"));
        return box;
    }

    let link = document.createElement("a");
    link.href = "/card/" + encodeURIComponent(cardId);

    if (image) {
        let picture = document.createElement("img");
        picture.src = image;
        picture.alt = name;
        picture.style.height = "150px";
        picture.style.display = "block";
        // if the picture fails to load, the name below is still there
        picture.addEventListener("error", () => {
            picture.remove();
        });
        link.appendChild(picture);
    }

    link.appendChild(makeText("span", name));
    box.appendChild(link);
    return box;
}

// Called when someone clicks Accept or Reject. "action" is "accept" or "reject".
async function respondToTrade(postId, action) {
    const response = await fetch(`/trades/${postId}/${action}`, { method: "POST" });

    if (!response.ok) {
        alert(await response.text());
    }

    // reload so the feed shows what changed
    loadPosts(feedSearch.value);
}

// Builds the box for one post and gives it back
function makePost(post) {
    let postDiv = document.createElement("div");

    postDiv.appendChild(makeText("h3", post.username));
    postDiv.appendChild(makeText("p", post.content));

    // a normal post is done here
    if (post.post_type !== "trade") {
        return postDiv;
    }

    postDiv.appendChild(makeCardBox("Offering:", post.trade_offer, post.offer_card_id, post.offer_image));
    postDiv.appendChild(makeCardBox("Looking For:", post.trade_want, post.want_card_id, post.want_image));

    // Now decide what to show under the trade: a message, or the Accept / Reject buttons
    let statusDiv = document.createElement("div");

    if (post.trade_status === "completed") {
        statusDiv.textContent = "Completed: traded with " + post.accepted_by_username;

    } else if (!post.offer_card_id) {
        // an old trade that was only text, so there is nothing to swap

    } else if (me === null) {
        statusDiv.textContent = "Log in to respond to this trade.";

    } else if (post.poster_id === me.id) {
        statusDiv.textContent = "This is your trade.";

    } else if (post.rejected_by_me) {
        statusDiv.textContent = "You rejected this trade.";

    } else {
        // Accept only shows up if you own the card they want
        if (post.i_own_wanted) {
            let acceptButton = makeText("button", "Accept");
            acceptButton.addEventListener("click", () => {
                respondToTrade(post.id, "accept");
            });
            statusDiv.appendChild(acceptButton);
        } else {
            statusDiv.textContent = "You don't own " + post.trade_want + ". ";
        }

        let rejectButton = makeText("button", "Reject");
        rejectButton.addEventListener("click", () => {
            respondToTrade(post.id, "reject");
        });
        statusDiv.appendChild(rejectButton);
    }

    postDiv.appendChild(statusDiv);
    return postDiv;
}