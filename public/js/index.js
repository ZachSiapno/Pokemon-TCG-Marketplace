let profileLink = document.getElementById("profileLink");
let welcome = document.getElementById("welcome");
let logoutButton = document.getElementById("logout");
let loginNavButton = document.getElementById("login");
let signUpNavButton = document.getElementById("signup");

let postForm = document.getElementById("postForm");
let loginToPost = document.getElementById("loginToPost");

// What to show when the server says somebody is logged in. "me" is { id, username, coins } from GET /me.
function showLoggedIn(me) {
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
fetch("/me").then(async (response) => {
    if (!response.ok) {
        showLoggedOut();
        return;
    }

    let me = await response.json();
    showLoggedIn(me);
}).catch((error) => {
    console.log(error);
    showLoggedOut();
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

let content = document.getElementById("content");

let postType = document.getElementById("postType");
let tradeOffer = document.getElementById("tradeOffer");
let tradeWant = document.getElementById("tradeWant");
let tradeFields = document.getElementById("tradeFields");
let postNote = document.getElementById("postNote");

// Shows a line under the form. Red for a problem, black for good news.
function showPostNote(text, isError) {
    if (isError) {
        postNote.style.color = "red";
    } else {
        postNote.style.color = "black";
    }
    postNote.textContent = text;
}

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

    showPostNote("", false);

    try {
        const response = await fetch(endpoint, {
            method: "POST",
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
            // the server explains what was wrong with the text, for example that it was too long
            showPostNote(await response.text(), true);
            return;
        }

        // It worked: empty the boxes, say so, and reload the list so the new post shows up at the top
        content.value = "";
        tradeOffer.value = "";
        tradeWant.value = "";
        showPostNote("Posted! Your post is at the top of Recent posts below.", false);
        loadPosts();
    } catch (error) {
        console.log(error);
        showPostNote("Could not reach the server. Try again.", true);
    }
});

// ---------- the list of posts ----------

let postsDiv = document.getElementById("posts");
let noPosts = document.getElementById("noPosts");

// Makes the box for one post and gives it back.
// textContent is used for everything a player typed, so text like <b> or <img ...> is shown as plain text
// and is never run as HTML. (innerHTML would run it.)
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

        let want = document.createElement("p");
        want.textContent = post.trade_want || "Nothing listed";
        postDiv.appendChild(want);
    }

    // when it was written
    let when = document.createElement("div");
    when.className = "post-time";
    when.textContent = new Date(post.created_at).toLocaleString();
    postDiv.appendChild(when);

    return postDiv;
}

// Asks the server for the newest posts and shows them, replacing what was there before
function loadPosts() {
    fetch("/posts")
    .then(response => response.json())
    .then(posts => {
        postsDiv.textContent = "";

        // "No posts yet" is only shown when the list is empty
        noPosts.hidden = posts.length > 0;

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
