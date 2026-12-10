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

let offerCard = document.getElementById("offerCard");
let wantSearch = document.getElementById("wantSearch");
let wantResults = document.getElementById("wantResults");
let wantChosen = document.getElementById("wantChosen");

let feedSearch = document.getElementById("feedSearch");
let feedMessage = document.getElementById("feedMessage");
let postsDiv = document.getElementById("posts");
let noPosts = document.getElementById("noPosts");

let me = null;           // who is logged in: { id, username, coins }, or null if nobody
let wantCardId = null;   // the card picked in the "card you want" search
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

// Fill the "offering" dropdown with the cards the logged in player owns
function loadMyCards() {
    fetch(`/users/${encodeURIComponent(me.username)}/collection`).then(async (response) => {
        let data = await response.json();

        for (let card of data.cards) {
            let option = document.createElement("option");
            option.value = card.id;
            option.textContent = `${card.name} (${card.setId} #${card.localId})`;
            offerCard.appendChild(option);
        }
    }).catch((error) => {
        console.log(error);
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
    }).catch((error) => {
        console.log(error);
    });
});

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
        if (!offerCard.value || !wantCardId) {
            showPostNote("Pick a card to offer and a card you want.", true);
            return;
        }

        body = {
            content: content.value,
            offerCardId: offerCard.value,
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
        offerCard.selectedIndex = 0;
        wantCardId = null;
        wantChosen.textContent = "";
        wantSearch.value = "";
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

            offerCard.value = post.offer_card_id;
            wantCardId = post.want_card_id;

            if (post.post_type === "trade") {
                wantSearch.value = post.trade_want || "";
                wantChosen.textContent =
                    "Looking for: " + post.trade_want;
            }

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