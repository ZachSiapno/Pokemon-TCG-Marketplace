// ---------- elements ----------
let profileLink = document.getElementById("profileLink");
let welcome = document.getElementById("welcome");
let logoutButton = document.getElementById("logout");
let loginNavButton = document.getElementById("login");
let signUpNavButton = document.getElementById("signup");

let postForm = document.getElementById("postForm");
let loginToPost = document.getElementById("loginToPost");
let content = document.getElementById("content");
let postType = document.getElementById("postType");
let tradeFields = document.getElementById("tradeFields");
let postNote = document.getElementById("postNote");

// the two card pickers of a trade post
let offerChosen = document.getElementById("offerChosen");
let offerToggle = document.getElementById("offerToggle");
let offerPicker = document.getElementById("offerPicker");
let offerSearch = document.getElementById("offerSearch");
let offerMessage = document.getElementById("offerMessage");
let offerGrid = document.getElementById("offerGrid");

let wantChosen = document.getElementById("wantChosen");
let wantToggle = document.getElementById("wantToggle");
let wantPicker = document.getElementById("wantPicker");
let wantSearch = document.getElementById("wantSearch");
let wantTier = document.getElementById("wantTier");
let wantSet = document.getElementById("wantSet");
let wantMessage = document.getElementById("wantMessage");
let wantGrid = document.getElementById("wantGrid");
let wantMore = document.getElementById("wantMore");

let feedSearch = document.getElementById("feedSearch");
let feedMessage = document.getElementById("feedMessage");
let postsDiv = document.getElementById("posts");
let noPosts = document.getElementById("noPosts");

let me = null;           // who is logged in: { id, username, coins }, or null if nobody
let offerCardId = null;  // the card picked in "Card you're offering" (one of your own cards)
let wantCardId = null;   // the card picked in "Card you want"
let editingTradeId = null;

// Shows a line under the form. Red for a problem, black for good news.
function showPostNote(text, isError) {
    if (isError) {
        postNote.style.color = "red";
    } else {
        postNote.style.color = "black";
    }
    postNote.textContent = text;
}

// ---------- logged in / logged out ----------

// What to show when the server says somebody is logged in. Uses the global "me".
function showLoggedIn() {
    welcome.textContent = "Logged in as " + me.username + " - " + me.coins + " coins";
    welcome.hidden = false;
    logoutButton.hidden = false;

    // the login buttons are not needed
    loginNavButton.hidden = true;
    signUpNavButton.hidden = true;

    // the post form is for logged in players only
    postForm.hidden = false;
    loginToPost.hidden = true;

    profileLink.href = "profile.html?user=" + encodeURIComponent(me.username);

    // Other pages still read these two. The server never trusts them, they are only a convenience.
    sessionStorage.setItem("userId", me.id);
    sessionStorage.setItem("username", me.username);
}

// What to show when nobody is logged in
function showLoggedOut() {
    me = null;

    welcome.hidden = true;
    logoutButton.hidden = true;

    loginNavButton.hidden = false;
    signUpNavButton.hidden = false;

    postForm.hidden = true;
    loginToPost.hidden = false;

    profileLink.href = "login.html";

    // forget a name left over from an earlier login
    sessionStorage.removeItem("userId");
    sessionStorage.removeItem("username");
}

// The server looks at the login cookie to answer, so this is the real answer.
// (/me answers with an error when nobody is logged in. That just means "logged out" here.)
// The feed is loaded AFTER this finishes, so makePost knows who "me" is.
fetch("/me").then(async (response) => {
    if (!response.ok) {
        showLoggedOut();
    } else {
        me = await response.json();
        showLoggedIn();
        loadMyCards();
    }
    loadPosts("");
}).catch((error) => {
    console.log(error);
    showLoggedOut();
    loadPosts("");
});

// The Logout button: tell the server to forget the login, then reload the page
logoutButton.addEventListener("click", () => {
    fetch("/logout", { method: "POST" }).then(() => {
        sessionStorage.removeItem("userId");
        sessionStorage.removeItem("username");
        window.location.reload();
    }).catch((error) => {
        console.log(error);
    });
});

// ---------- the post form ----------

// The card boxes are only shown for a trade post
postType.addEventListener("change", () => {
    if (postType.value === "trade") {
        tradeFields.style.display = "block";
    } else {
        tradeFields.style.display = "none";
    }
});

// ---------- picking the cards for a trade ----------
//
// A trade post has two cards: one you offer (picked from the cards you own) and one you want (searched in
// the whole card catalog). Both are picked from a GRID OF CARD PICTURES, so you see what the card looks like.
// Every card in the catalog is one exact printing (its own id), so picking a picture picks exactly that card.
// The page keeps the picked cards in offerCardId and wantCardId. Those two ids are what get sent to the server.

let myCards = [];       // every card the logged in player owns (filled by loadMyCards)
let setNameOf = {};     // a set's id -> its real name, like setNameOf["xy3"] = "Furious Fists" (filled by loadSetNames)

// The name to show for a set. Until the names have loaded (or if TCGdex is down) this is just the id.
function setLabel(setId) {
    return setNameOf[setId] || setId;
}

// Gets the set names from the server (GET /sets) and swaps them in everywhere a set id is already showing.
// If it fails (it needs TCGdex), the ids just stay. Everything still works.
function loadSetNames() {
    fetch("/sets").then(async (response) => {
        if (!response.ok) {
            return;
        }
        let sets = await response.json();
        for (let set of sets) {
            setNameOf[set.id] = set.name;
        }
        // every place that shows a set has data-set="the id" on it
        for (let element of document.querySelectorAll("[data-set]")) {
            element.textContent = setLabel(element.dataset.set);
        }
    }).catch((error) => {
        console.log(error);
    });
}

// Fills the "Any set" dropdown with the sets that really are in our cards table (GET /catalog/filters)
function loadSetFilter() {
    fetch("/catalog/filters").then(async (response) => {
        if (!response.ok) {
            return;
        }
        let filters = await response.json();
        for (let item of filters.sets) {
            let option = document.createElement("option");
            option.value = item.id;
            option.dataset.set = item.id;     // loadSetNames() swaps in the real name later
            option.textContent = setLabel(item.id);
            wantSet.appendChild(option);
        }
    }).catch((error) => {
        console.log(error);
    });
}

// Makes one card in a grid: the picture, with the name, the set and number, and the rarity under it.
// The border color shows the rarity (data-tier). Clicking it calls onPick(card).
// If the picture is missing or does not load, the name is shown instead.
function makeCardTile(card, onPick) {
    let tile = document.createElement("button");
    tile.type = "button";
    tile.className = "card-tile";
    tile.dataset.tier = card.tier;

    let nameBox = document.createElement("div");
    nameBox.className = "tile-name";
    nameBox.textContent = card.name;

    if (card.image) {
        let picture = document.createElement("img");
        picture.src = card.image;
        picture.alt = card.name;
        // if the picture does not load, take it away (the name is always shown under it anyway)
        picture.addEventListener("error", () => {
            picture.remove();
        });
        tile.appendChild(picture);
    }

    tile.appendChild(nameBox);

    // "Furious Fists #72". The set name is its own span, so loadSetNames() can swap in the real name later.
    let where = document.createElement("div");
    where.className = "tile-where";
    let setSpan = document.createElement("span");
    setSpan.dataset.set = card.setId;
    setSpan.textContent = setLabel(card.setId);
    where.append(setSpan, " #" + card.localId);
    tile.appendChild(where);

    let rarity = document.createElement("div");
    rarity.className = "tile-rarity";
    rarity.textContent = card.rarity || card.tier;
    tile.appendChild(rarity);

    tile.addEventListener("click", () => {
        onPick(card);
    });
    return tile;
}

// Shows the card that was picked (a small picture and its name) in the "picked so far" box.
// Give it null to show "No card picked yet."
// card is { name, image, setId, localId }. setId and localId may be missing (when editing a trade).
function showChosenCard(box, card) {
    box.textContent = "";

    if (card === null) {
        box.textContent = "No card picked yet.";
        return;
    }

    if (card.image) {
        let picture = document.createElement("img");
        picture.src = card.image;
        picture.alt = card.name;
        picture.addEventListener("error", () => {
            picture.remove();
        });
        box.appendChild(picture);
    }

    let text = document.createElement("span");
    text.textContent = card.name;
    box.appendChild(text);

    if (card.setId) {
        let where = document.createElement("small");
        let setSpan = document.createElement("span");
        setSpan.dataset.set = card.setId;
        setSpan.textContent = setLabel(card.setId);
        where.append(setSpan, " #" + card.localId);
        box.appendChild(where);
    }
}

// Clears both pickers back to "No card picked yet." (used after a post is saved)
function clearPickedCards() {
    offerCardId = null;
    wantCardId = null;
    showChosenCard(offerChosen, null);
    showChosenCard(wantChosen, null);
    offerPicker.hidden = true;
    wantPicker.hidden = true;
    offerToggle.textContent = "Pick from my cards";
    wantToggle.textContent = "Search for a card";
    offerSearch.value = "";
    wantSearch.value = "";
    wantTier.value = "";
    wantSet.value = "";
    wantGrid.textContent = "";
    wantMessage.textContent = "Type a card name to see the matching cards.";
    wantMore.hidden = true;
}

// ----- the card you are OFFERING: picked from the cards you own -----

// Gets the cards the logged in player owns (the same list as their collection page)
function loadMyCards() {
    fetch(`/users/${encodeURIComponent(me.username)}/collection`).then(async (response) => {
        let data = await response.json();
        myCards = data.cards;
        showMyCards();
    }).catch((error) => {
        console.log(error);
    });
}

// Draws the grid of your cards that match what is typed in the filter box (all of them if it is empty).
// Only the first 60 are drawn, so the page stays quick. Typing narrows the list down.
function showMyCards() {
    let typed = offerSearch.value.trim().toLowerCase();

    let matches = [];
    for (let card of myCards) {
        if (card.name.toLowerCase().includes(typed)) {
            matches.push(card);
        }
    }

    offerGrid.textContent = "";
    for (let card of matches.slice(0, 60)) {
        offerGrid.appendChild(makeCardTile(card, (picked) => {
            offerCardId = picked.id;
            showChosenCard(offerChosen, picked);
            offerPicker.hidden = true;
            offerToggle.textContent = "Change card";
        }));
    }

    if (myCards.length === 0) {
        offerMessage.textContent = "You don't own any cards yet. Buy a pack first.";
    } else if (matches.length === 0) {
        offerMessage.textContent = "None of your cards match.";
    } else if (matches.length > 60) {
        offerMessage.textContent = "Showing 60 of your " + matches.length + " matching cards. Type to narrow it down.";
    } else {
        offerMessage.textContent = "";
    }
}

// The button opens and closes the picker
offerToggle.addEventListener("click", () => {
    offerPicker.hidden = !offerPicker.hidden;
});

offerSearch.addEventListener("input", showMyCards);

// ----- the card you WANT: searched in every card of the catalog -----

let wantPage = 1;            // which batch of 60 cards is the newest one shown
let wantSearchNumber = 0;    // counts searches, so a slow old answer can't replace a newer one
let wantTimer = null;        // the "wait until typing stops" timer

// Asks the server for cards matching the search box and the two dropdowns (GET /catalog/cards).
// page 1 starts a new search. Higher pages add the next 60 cards under the ones already shown.
function searchWantCards(page) {
    let name = wantSearch.value.trim();

    // Nothing to search for yet. Searching with no words at all would just list every card.
    if (name.length < 2 && wantTier.value === "" && wantSet.value === "") {
        wantSearchNumber++;
        wantGrid.textContent = "";
        wantMore.hidden = true;
        wantMessage.textContent = "Type a card name to see the matching cards.";
        return;
    }

    wantSearchNumber++;
    let thisSearch = wantSearchNumber;
    wantPage = page;

    let query = "?page=" + page;
    if (name.length >= 2) {
        query += "&name=" + encodeURIComponent(name);
    }
    if (wantTier.value !== "") {
        query += "&tier=" + encodeURIComponent(wantTier.value);
    }
    if (wantSet.value !== "") {
        query += "&set=" + encodeURIComponent(wantSet.value);
    }

    fetch("/catalog/cards" + query).then(async (response) => {
        // a newer search was started while this one was loading, so ignore this answer
        if (thisSearch !== wantSearchNumber) {
            return;
        }
        if (!response.ok) {
            wantMessage.textContent = "Could not search the cards.";
            return;
        }
        let data = await response.json();

        if (page === 1) {
            wantGrid.textContent = "";
        }

        for (let card of data.cards) {
            wantGrid.appendChild(makeCardTile(card, (picked) => {
                wantCardId = picked.id;
                showChosenCard(wantChosen, picked);
                wantPicker.hidden = true;
                wantToggle.textContent = "Change card";
            }));
        }

        let shown = wantGrid.children.length;
        if (data.total === 0) {
            wantMessage.textContent = "No cards found.";
        } else {
            wantMessage.textContent = "Showing " + shown + " of " + data.total + " cards.";
        }
        wantMore.hidden = shown >= data.total;
    }).catch((error) => {
        console.log(error);
        if (thisSearch === wantSearchNumber) {
            wantMessage.textContent = "Could not search the cards.";
        }
    });
}

// The button opens and closes the picker
wantToggle.addEventListener("click", () => {
    wantPicker.hidden = !wantPicker.hidden;
    if (!wantPicker.hidden) {
        wantSearch.focus();
    }
});

// Typing searches after a short pause (so it does not search for every single letter)
wantSearch.addEventListener("input", () => {
    clearTimeout(wantTimer);
    wantTimer = setTimeout(() => {
        searchWantCards(1);
    }, 300);
});

// Changing a dropdown searches right away
wantTier.addEventListener("change", () => {
    searchWantCards(1);
});
wantSet.addEventListener("change", () => {
    searchWantCards(1);
});

wantMore.addEventListener("click", () => {
    searchWantCards(wantPage + 1);
});

loadSetNames();
loadSetFilter();

// When the form is sent: save the post on the server, then show the newest posts again
postForm.addEventListener("submit", async (e) => {
    e.preventDefault();      // stops the browser from reloading the page

    if (me === null) {
        showPostNote("Please log in to post.", true);
        return;
    }

    // A normal post only has text. A trade post also has the card offered and the card wanted.
    let endpoint = "/posts";
    let body = { content: content.value };

    if (postType.value === "trade") {
        if (!offerCardId || !wantCardId) {
            showPostNote("Pick a card to offer and a card you want.", true);
            return;
        }

        body = {
            content: content.value,
            offerCardId: offerCardId,
            wantCardId: wantCardId
        };

        if (editingTradeId !== null) {
            endpoint = `/trade-posts/${editingTradeId}`;
        } else {
            endpoint = "/trade-posts";
        }
    }

    showPostNote("", false);
    let method = "POST";

    if (editingTradeId !== null) {
        method = "PUT";
    }
    
    try {
        const response = await fetch(endpoint, {
            method,
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(body)
        });

        if (response.status === 403) {
            // the server only answers 403 when nobody is logged in (the login may have run out)
            showLoggedOut();
            showPostNote("Please log in to post.", true);
            return;
        }
        if (!response.ok) {
            // the server explains what was wrong, for example that the text was too long
            showPostNote(await response.text(), true);
            return;
        }

        // It worked: empty the boxes, say so, and reload the list so the new post shows up at the top
        content.value = "";
        clearPickedCards();
        editingTradeId = null;
        showPostNote("Posted! Your post is at the top of Recent posts below.", false);
        loadPosts(feedSearch.value);
    } catch (error) {
        console.log(error);
        showPostNote("Could not reach the server. Try again.", true);
    }
});

// ---------- the list of posts ----------

// reload the feed every time something is typed in the search bar
feedSearch.addEventListener("input", () => {
    loadPosts(feedSearch.value);
});

// Asks the server for the newest posts (matching the search text, if any) and shows them
function loadPosts(search) {
    fetch("/posts?q=" + encodeURIComponent(search.trim())).then(async (response) => {
        let posts = await response.json();

        postsDiv.textContent = "";

        // Empty list: "No posts yet" if nobody searched, "Nothing found." if they did
        if (posts.length === 0 && search.trim() === "") {
            noPosts.hidden = false;
            feedMessage.textContent = "";
        } else if (posts.length === 0) {
            noPosts.hidden = true;
            feedMessage.textContent = "Nothing found.";
        } else {
            noPosts.hidden = true;
            feedMessage.textContent = "";
        }

        for (let post of posts) {
            postsDiv.appendChild(makePost(post));
        }
    }).catch((error) => {
        console.log(error);
        postsDiv.textContent = "Could not load the posts.";
    });
}

// Small helper: makes an element like <p> or <h3> with some text in it.
// textContent is used (not innerHTML) so text like <b> or <img ...> is shown as plain text
// and is never run as HTML.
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

// Makes the box for one post and gives it back
function makePost(post) {
    let postDiv = document.createElement("div");

    // who wrote it
    // The name is a link to that player's profile (profile.html?user=name).
    // encodeURIComponent makes the name safe to put in an address, and textContent keeps it plain text.
    let who = document.createElement("h3");
    let nameLink = document.createElement("a");
    nameLink.href = "profile.html?user=" + encodeURIComponent(post.username);
    nameLink.textContent = post.username;
    who.appendChild(nameLink);
    postDiv.appendChild(who);
    // what they wrote
    let text = document.createElement("p");
    text.textContent = post.content;
    postDiv.appendChild(text);

    // a trade post also shows the card offered and the card wanted
    if (post.post_type === "trade") {
        postDiv.appendChild(makeCardBox("Offering:", post.trade_offer, post.offer_card_id, post.offer_image));
        postDiv.appendChild(makeCardBox("Looking For:", post.trade_want, post.want_card_id, post.want_image));
    }

    // when it was written
    let when = document.createElement("div");
    when.className = "post-time";
    when.textContent = new Date(post.created_at).toLocaleString();
    postDiv.appendChild(when);

    // a normal post is done here
    if (post.post_type !== "trade") {
        return postDiv;
    }

    // Now decide what to show under the trade: a message, or the Accept / Reject buttons
    let statusDiv = document.createElement("div");

    if (post.trade_status === "completed") {
        statusDiv.textContent = "Completed: traded with " + post.accepted_by_username;

    } else if (!post.offer_card_id) {
        // an old trade that was only text, so there is nothing to swap

    } else if (me === null) {
        statusDiv.textContent = "Log in to respond to this trade.";

    } else if (post.poster_id === me.id) {

        statusDiv.textContent = "This is your trade. ";

        let editButton = makeText("button", "Edit");

        editButton.addEventListener("click", () => {

            editingTradeId = post.id;

            content.value = post.content;

            // show the two cards of this trade as the picked cards (the picture comes with the post)
            offerCardId = post.offer_card_id;
            wantCardId = post.want_card_id;
            showChosenCard(offerChosen, { name: post.trade_offer, image: post.offer_image });
            showChosenCard(wantChosen, { name: post.trade_want, image: post.want_image });
            offerToggle.textContent = "Change card";
            wantToggle.textContent = "Change card";

            postType.value = "trade";
            tradeFields.style.display = "block";

            window.scrollTo({
                top: 0,
                behavior: "smooth"
            });
        });

        statusDiv.appendChild(editButton);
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