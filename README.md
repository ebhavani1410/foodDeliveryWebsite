# Sunday food delivery app

Sunday is a local food ordering app with account creation and login, a searchable menu, a per-account cart, cash-on-delivery checkout, and account-specific order history. The Python server serves the UI and API. SQLite stores account, session, and order data on this computer.

## Requirements

- Python 3.10 or newer
- No npm packages or separate database server are needed

## Start the app

From this project directory, start the server:

```sh
python3 server.py
```

On Windows, use `py server.py` if `python3` is not available. The server prints its address and database location when it starts. Open this address in a browser:

```text
http://127.0.0.1:8000
```

Keep the terminal running while using the app. Stop the server with `Ctrl+C`. Do not open `index.html` directly; sign-in, sessions, and checkout need the local server.

If port 8000 is already in use, choose another port:

```sh
SUNDAY_PORT=8001 python3 server.py
```

Then open `http://127.0.0.1:8001`.

## Create an account or log in

1. Select **Create account**.
2. Enter a name in lower camelCase using letters only. The first word starts lowercase and each following word starts uppercase, with no spaces. Examples: `maya` or `mayaRao`.
3. Enter a valid Gmail address ending in `@gmail.com`.
4. Choose a password of at least 6 characters, then submit the form.
5. To return later, log in with the same email and password.

The browser checks the signup fields, and the server checks them again. Email addresses are saved in lowercase. Login sessions last 30 days and are restored automatically when you revisit the app in the same browser, unless you log out or clear the browser’s cookies.

## Browse and place an order

1. Browse the menu or filter it by category. Use the search field to find a dish.
2. Select **+ Add** to put a dish in your cart. Adjust quantities in the cart.
3. Choose **Place your order**. The checkout payment method is cash on delivery.
4. Find the order and its status under **My orders**.

Order totals are calculated by the server from its menu prices. Each order is saved to the account that was signed in at checkout.

## Switch accounts and resume

Select the profile’s log-out button before signing into a different account on the same browser. Each account has its own server-side order history. The browser also saves each account’s cart and last page, menu search/category, scroll position, and cart drawer state separately by email. Signing back into an account restores that account’s saved browser state.

Browser-saved carts and page state belong to that browser profile; they do not sync to another browser or device. Orders and account records are stored in SQLite and are available after restarting the server.

## Data storage and backup

The server creates this SQLite database automatically on first start:

```text
app-data/sunday.sqlite3
```

It contains the `users`, `sessions`, `orders`, and `order_items` tables. Passwords are stored as salted PBKDF2 hashes. Session tokens are stored as hashes in the database and the browser receives an HttpOnly cookie.

Keep the `app-data` directory to retain accounts and orders. To back up the database, stop the server and copy `app-data/sunday.sqlite3` to a safe location. Restore it by stopping the server and placing the database back at that path.

To permanently reset all accounts, sessions, and orders, stop the server and delete `app-data/sunday.sqlite3`. The server will create a new empty database on the next start. This action cannot be undone unless you have a backup.

## Project files

- `server.py` — local HTTP server, API, account/session handling, and SQLite persistence
- `index.html` — sign-in, menu, cart, and order-history UI
- `styles.css` — responsive app styles
- `app.js` — menu filtering and browser interactions
- `app-data/sunday.sqlite3` — local database created at runtime; excluded from Git

Food photos and fonts are loaded from Unsplash and Google Fonts when an internet connection is available. The app itself and its database run locally.
