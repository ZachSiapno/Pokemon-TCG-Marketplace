/*
    coins.js

    The code for coins.html (the page where players buy coins with Stripe).

    The order things happen in:
      1. Ask the server who is logged in (/me) and show the coin balance.
      2. Ask the server which coin packs are for sale (/coins/options) and draw a box for each.
      3. Show the purchase history (/coins/history).
      4. If Stripe just sent the player back here (?status=success or ?status=cancelled), show a message.
      5. When a Buy button is clicked, ask the server for a Stripe payment page (/coins/checkout)
         and send the browser there.

    The server adds the coins when STRIPE tells it the payment worked (a "webhook"), which can
    happen a second or two AFTER the player lands back here. So after a successful payment
    this page checks the history again every second until the new purchase shows up.
*/

let messageLine = document.getElementById("message");
let coinsBox = document.getElementById("coins");
let loginNote = document.getElementById("loginNote");
let packsBox = document.getElementById("packs");
let historyList = document.getElementById("history");
let noHistory = document.getElementById("noHistory");

let loggedIn = false;

// Show a message. Pass true as the second value to make it red.
function showMessage(text, isError) {
    messageLine.textContent = text;
    if (isError) {
        messageLine.classList.add("error");
    } else {
        messageLine.classList.remove("error");
    }
}

// 1. Who is logged in? Fills in the coin balance (or shows the "please log in" note).
function loadBalance() {
    return fetch("/me").then(async (response) => {
        if (!response.ok) {
            // 403 means nobody is logged in
            loggedIn = false;
            coinsBox.textContent = "-";
            loginNote.hidden = false;
            return;
        }
        let data = await response.json();
        loggedIn = true;
        coinsBox.textContent = data.coins;
        loginNote.hidden = true;
    });
}

// 2. Draw one box for each coin pack. "packs" looks like { small: { coins: 200, price: 199 }, ... }
function showPacks(packs) {
    packsBox.textContent = "";

    for (let packId in packs) {
        let pack = packs[packId];

        let box = document.createElement("div");
        box.className = "coinPack";

        let amount = document.createElement("div");
        amount.className = "amount";
        amount.textContent = pack.coins + " coins";

        // The server sends the price in cents (199), so divide by 100 to show dollars ($1.99)
        let price = document.createElement("div");
        price.className = "price";
        price.textContent = "$" + (pack.price / 100).toFixed(2);

        // Tell the player what the coins are worth (Standard packs cost 50 coins)
        let note = document.createElement("p");
        note.className = "note";
        note.textContent = "About " + Math.floor(pack.coins / 50) + " Standard packs";

        let button = document.createElement("button");
        button.textContent = "Buy";
        button.addEventListener("click", () => {
            buyPack(packId, button);
        });

        box.append(amount, price, note, button);
        packsBox.appendChild(box);
    }
}

function loadPacks() {
    return fetch("/coins/options").then(async (response) => {
        if (!response.ok) {
            showMessage("Could not load the coin packs", true);
            return;
        }
        let data = await response.json();
        showPacks(data.packs);
    });
}

// 3. Draw the purchase history. Returns the id of the newest purchase (0 if there are none).
function loadHistory() {
    return fetch("/coins/history").then(async (response) => {
        historyList.textContent = "";

        if (!response.ok) {
            // not logged in, so there is no history to show
            noHistory.hidden = true;
            return 0;
        }

        let purchases = await response.json();
        noHistory.hidden = purchases.length > 0;

        for (let purchase of purchases) {
            let item = document.createElement("li");
            let date = new Date(purchase.createdAt).toLocaleString();
            item.textContent = purchase.coins + " coins for $" + (purchase.amountCents / 100).toFixed(2) + " (" + date + ")";
            historyList.appendChild(item);
        }

        if (purchases.length === 0) {
            return 0;
        }
        return purchases[0].id;   // the list is newest first
    });
}

// 5. A Buy button was clicked: ask the server for a Stripe page, then go there.
function buyPack(packId, button) {
    if (!loggedIn) {
        showMessage("Please log in first", true);
        return;
    }

    button.disabled = true;   // so a double click cannot start two payments
    showMessage("Opening Stripe...", false);

    fetch("/coins/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packId: packId })
    }).then(async (response) => {
        if (!response.ok) {
            showMessage(await response.text(), true);
            button.disabled = false;
            return;
        }
        let data = await response.json();
        window.location.href = data.url;   // leave our site and go to Stripe's payment page
    }).catch(() => {
        showMessage("Could not reach the server", true);
        button.disabled = false;
    });
}

// 4. After a successful payment, wait for the webhook to add the coins.
// "lastSeenId" is the newest purchase we knew about BEFORE paying. When a newer one appears, we are done.
function waitForCoins(lastSeenId) {
    let tries = 0;
    showMessage("Payment received! Adding your coins...", false);

    let timer = setInterval(() => {
        tries++;
        loadHistory().then((newestId) => {
            loadBalance();
            if (newestId > lastSeenId) {
                clearInterval(timer);
                showMessage("Done! Your coins were added.", false);
            } else if (tries >= 15) {
                clearInterval(timer);
                showMessage("Payment received! If your coins are not showing yet, refresh this page in a moment.", false);
            }
        });
    }, 1000);
}

// Start: load everything, then look at what Stripe sent us back with.
Promise.all([loadBalance(), loadPacks(), loadHistory()]).then((results) => {
    let status = new URLSearchParams(window.location.search).get("status");

    if (status === "cancelled") {
        showMessage("Payment cancelled. You were not charged.", false);
    } else if (status === "success") {
        // results[2] is the newest purchase id from the first history load (before the webhook, if it is slow).
        waitForCoins(results[2]);
    }
}).catch(() => {
    showMessage("Could not load the page", true);
});
