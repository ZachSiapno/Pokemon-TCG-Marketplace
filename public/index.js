// for index.html
//
// The home page. What this file does:
//   1. Points the Profile link at the logged in player's profile.
//   2. Lets the player make a normal post or a trade post (the form at the top).
//   3. Shows the newest posts from everybody (GET /posts).
//
// Who is posting is decided by the SERVER, from the login cookie. This file never sends a user id.

// ---------- the Profile link ----------

let profileLink = document.getElementById("profileLink");

// sessionStorage only remembers the name for this link. The server never trusts it.
let savedName = sessionStorage.getItem("username");
if (savedName) {
    profileLink.href = `profile.html?user=${encodeURIComponent(savedName)}`;
} else {
    // nobody has logged in in this tab, so send them to log in
    profileLink.href = "login.html";
}

// ---------- the post form ----------

let postForm = document.getElementById("postForm");
let content = document.getElementById("content");

let postType = document.getElementById("postType");
let tradeOffer = document.getElementById("offerCard");
let tradeWant = document.getElementById("wantSearch");
let tradeFields = document.getElementById("tradeFields");
let postNote = document.getElementById("postNote");

let searchResults =
    document.getElementById("wantResults");
let editingTradeId = null;


tradeWant.addEventListener("input", async () => {

    if (tradeWant.value.length < 2) {
        searchResults.textContent = "";
        return;
    }

    const response = await fetch(
        "/cards-search?q=" + encodeURIComponent(tradeWant.value)
    );

    const cards = await response.json();

    searchResults.textContent = "";

    for (const card of cards) {

        let button = document.createElement("button");

        button.type = "button";

        button.textContent =
            `${card.name} (${card.set_id} #${card.local_id})`;

        button.addEventListener("click", () => {

            tradeWant.value = card.name;

            searchResults.textContent = "";
        });

        searchResults.appendChild(button);
    }
});

// The offer and want boxes are only shown for a trade post
postType.addEventListener("change", () => {
    if (postType.value === "trade") {
        tradeFields.style.display = "block";
    }
    else {
        tradeFields.style.display = "none";
    }
});

// When the form is sent: save the post on the server, then show the newest posts again
postForm.addEventListener("submit", async (e) => {
    e.preventDefault();      // stops the browser from reloading the page

    // A normal post only has text. A trade post also has what is offered and wanted.
    let endpoint = "/posts";
    let body = { content: content.value };

    if (postType.value === "trade") {
        endpoint = "/trade-posts";
        body.tradeOffer = tradeOffer.value;
        body.tradeWant = tradeWant.value;
    }

    postNote.textContent = "";

    let method = "POST";

    if (editingTradeId !== null) {
        endpoint = `/trade-posts/${editingTradeId}`;
        method = "PUT";
    }

    try {
        const response = await fetch(endpoint, {
            method: method,
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(body)
        });

        if (response.status === 403) {
            // the server only answers 403 when nobody is logged in
            postNote.textContent = "Please log in to post.";
            return;
        }
        if (!response.ok) {
            // the server explains what was wrong with the text, for example that it was too long
            postNote.textContent = await response.text();
            return;
        }

        // It worked: empty the boxes and reload the list so the new post shows up
        content.value = "";
        tradeOffer.value = "";
        tradeWant.value = "";
        editingTradeId = null;
        loadPosts();
    } catch (error) {
        console.log(error);
        postNote.textContent = "Could not reach the server. Try again.";
    }
});

// ---------- the list of posts ----------

let postsDiv = document.getElementById("posts");

// Makes the box for one post and gives it back.
// textContent is used for everything a player typed, so text like <b> or <img ...> is shown as plain text
// and is never run as HTML. (innerHTML would run it.)
function makePost(post) {
    let postDiv = document.createElement("div");

    // who wrote it
    let who = document.createElement("h3");
    who.textContent = post.username;
    postDiv.appendChild(who);

    // what they wrote
    let text = document.createElement("p");
    text.textContent = post.content;
    postDiv.appendChild(text);

    // a trade post also shows what is offered and what is wanted
    if (post.post_type === "trade") {
        let offerLabel = document.createElement("strong");
        offerLabel.textContent = "Offering:";
        postDiv.appendChild(offerLabel);

        let offer = document.createElement("p");
        offer.textContent = post.trade_offer || "Nothing listed";
        postDiv.appendChild(offer);

        let wantLabel = document.createElement("strong");
        wantLabel.textContent = "Looking For:";
        postDiv.appendChild(wantLabel);

        if (true) {
            console.log("post username =", post.username);
            console.log("saved name =", savedName);
            let editButton = document.createElement("button");

            editButton.textContent = "Edit";

            editButton.addEventListener("click", () => {

                content.value = post.content;
                tradeOffer.value = post.trade_offer;
                tradeWant.value = post.trade_want;

                editingTradeId = post.id;
            });

            postDiv.appendChild(editButton);
        }

        let want = document.createElement("p");
        want.textContent = post.trade_want || "Nothing listed";
        postDiv.appendChild(want);
    }

    return postDiv;
}

// Asks the server for the newest posts and shows them, replacing what was there before
function loadPosts() {
    fetch("/posts")
    .then(response => response.json())
    .then(posts => {
        postsDiv.textContent = "";

        posts.forEach(post => {
            postsDiv.appendChild(makePost(post));
        });
    })
    .catch((error) => {
        console.log(error);
        postsDiv.textContent = "Could not load the posts.";
    });
}

loadPosts();
