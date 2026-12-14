#!/usr/bin/env python3
"""Local Sunday food delivery app server (stdlib only)."""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "app-data"
DB_PATH = DATA_DIR / "sunday.sqlite3"
HOST = os.environ.get("SUNDAY_HOST", "127.0.0.1")
PORT = int(os.environ.get("SUNDAY_PORT", "8000"))
SESSION_DAYS = 30

# Prices and names are kept on the server so the browser cannot alter order totals.
DISHES = {
    "classic-burger": ("Sunday Smash Burger", 249),
    "burrata-pasta": ("Creamy Pesto Pasta", 289),
    "margherita": ("Garden Margherita", 319),
    "crispy-fries": ("Truffle Parmesan Fries", 149),
    "grain-bowl": ("The Green Goddess Bowl", 269),
    "brownie": ("Warm Fudge Brownie", 129),
    "chicken-wrap": ("Crispy Chicken Wrap", 229),
    "lemonade": ("Pink Citrus Cooler", 99),
    "tacos": ("Crispy Cauliflower Tacos", 219),
}


def connect_db() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    db.execute("PRAGMA busy_timeout = 10000")
    return db


@contextmanager
def db_connection():
    db = connect_db()
    try:
        with db:
            yield db
    finally:
        db.close()


def initialize_db() -> None:
    with db_connection() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                password_salt TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at INTEGER NOT NULL,
                created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
            CREATE TABLE IF NOT EXISTS orders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL REFERENCES users(id),
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                status TEXT NOT NULL DEFAULT 'ON ITS WAY',
                payment_method TEXT NOT NULL DEFAULT 'cash_on_delivery',
                total INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS orders_user_date ON orders(user_id, id DESC);
            CREATE TABLE IF NOT EXISTS order_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                dish_id TEXT NOT NULL,
                name TEXT NOT NULL,
                quantity INTEGER NOT NULL,
                unit_price INTEGER NOT NULL
            );
        """)


class AppHandler(BaseHTTPRequestHandler):
    server_version = "SundayLocal/1.0"

    def log_message(self, fmt: str, *args: object) -> None:
        print(f"{self.log_date_time_string()} {self.address_string()} {fmt % args}")

    def send_json(self, status: int, payload: dict, cookie: str | None = None) -> None:
        data = json.dumps(payload, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(data)

    def read_json(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length < 1 or length > 32_000:
                raise ValueError
            value = json.loads(self.rfile.read(length))
            if not isinstance(value, dict):
                raise ValueError
            return value
        except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
            raise ValueError("Send a valid JSON request.") from None

    def current_user(self, db: sqlite3.Connection) -> sqlite3.Row | None:
        cookie = SimpleCookie()
        try:
            cookie.load(self.headers.get("Cookie", ""))
            raw_token = cookie.get("sunday_session")
        except Exception:
            raw_token = None
        if not raw_token:
            return None
        token_hash = hashlib.sha256(raw_token.value.encode()).hexdigest()
        row = db.execute("""
            SELECT users.id, users.name, users.email
            FROM sessions JOIN users ON users.id = sessions.user_id
            WHERE sessions.token_hash = ? AND sessions.expires_at > ?
        """, (token_hash, int(time.time()))).fetchone()
        if row is None:
            db.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
        return row

    def issue_session(self, db: sqlite3.Connection, user_id: int) -> str:
        raw_token = secrets.token_urlsafe(36)
        token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
        now = int(time.time())
        db.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
        db.execute("INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)",
                   (token_hash, user_id, now + SESSION_DAYS * 86400, now))
        return f"sunday_session={raw_token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_DAYS * 86400}"

    def do_GET(self) -> None:
        path = urlsplit(self.path).path
        if path.startswith("/api/"):
            with db_connection() as db:
                user = self.current_user(db)
                if path == "/api/me":
                    if user is None:
                        self.send_json(200, {"user": None})
                    else:
                        self.send_json(200, {"user": {"name": user["name"], "email": user["email"]}})
                    return
                if user is None:
                    self.send_json(401, {"error": "Please log in to continue."})
                    return
                if path == "/api/orders":
                    rows = db.execute("""
                        SELECT o.id, o.created_at, o.status, o.payment_method, o.total,
                               i.name, i.quantity
                        FROM orders o JOIN order_items i ON i.order_id = o.id
                        WHERE o.user_id = ? ORDER BY o.id DESC, i.id
                    """, (user["id"],)).fetchall()
                    grouped: dict[int, dict] = {}
                    for row in rows:
                        order_id = row["id"]
                        if order_id not in grouped:
                            grouped[order_id] = {"id": str(order_id).zfill(6), "createdAt": row["created_at"].replace(" ", "T") + "Z",
                                                 "status": row["status"], "paymentMethod": row["payment_method"],
                                                 "total": row["total"], "items": []}
                        grouped[order_id]["items"].append({"name": row["name"], "qty": row["quantity"]})
                    self.send_json(200, {"orders": list(grouped.values())})
                    return
                self.send_json(404, {"error": "Not found."})
                return
        self.serve_static(path)

    def do_POST(self) -> None:
        path = urlsplit(self.path).path
        try:
            body = self.read_json()
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
            return
        if path in ("/api/signup", "/api/login"):
            self.handle_auth(path, body)
            return
        if path == "/api/logout":
            cookie = SimpleCookie()
            try:
                cookie.load(self.headers.get("Cookie", ""))
                token = cookie.get("sunday_session")
            except Exception:
                token = None
            if token:
                digest = hashlib.sha256(token.value.encode()).hexdigest()
                with db_connection() as db:
                    db.execute("DELETE FROM sessions WHERE token_hash = ?", (digest,))
            self.send_json(200, {"ok": True}, "sunday_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0")
            return
        if path == "/api/orders":
            self.handle_checkout(body)
            return
        self.send_json(404, {"error": "Not found."})

    def handle_auth(self, path: str, body: dict) -> None:
        email = str(body.get("email", "")).strip().lower()
        password = str(body.get("password", ""))
        if len(email) > 254 or "@" not in email or "." not in email.rsplit("@", 1)[-1]:
            self.send_json(400, {"error": "Enter a valid email address."})
            return
        if len(password) < 6 or len(password) > 256:
            self.send_json(400, {"error": "Password must be between 6 and 256 characters."})
            return
        with db_connection() as db:
            if path == "/api/signup":
                name = " ".join(str(body.get("name", "")).split())
                if not re.fullmatch(r"[a-z]+(?:[A-Z][a-z]*)*", name):
                    self.send_json(400, {"error": "Name must be lower camelCase using letters only, like alexMorgan."})
                    return
                if not re.fullmatch(r"[A-Za-z0-9._%+-]+@gmail\.com", email, re.IGNORECASE):
                    self.send_json(400, {"error": "Use a valid @gmail.com address to create an account."})
                    return
                salt = secrets.token_hex(16)
                password_hash = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 310_000).hex()
                try:
                    cursor = db.execute("INSERT INTO users(name,email,password_hash,password_salt) VALUES(?,?,?,?)",
                                        (name, email, password_hash, salt))
                except sqlite3.IntegrityError:
                    self.send_json(409, {"error": "An account with that email already exists. Log in instead."})
                    return
                user_id = cursor.lastrowid
                user_name = name
            else:
                row = db.execute("SELECT id,name,password_hash,password_salt FROM users WHERE email = ?", (email,)).fetchone()
                candidate = hashlib.pbkdf2_hmac("sha256", password.encode(), row["password_salt"].encode(), 310_000).hex() if row else ""
                if row is None or not secrets.compare_digest(candidate, row["password_hash"]):
                    self.send_json(401, {"error": "Email or password is incorrect."})
                    return
                user_id, user_name = row["id"], row["name"]
            cookie = self.issue_session(db, user_id)
        self.send_json(200, {"user": {"name": user_name, "email": email}}, cookie)

    def handle_checkout(self, body: dict) -> None:
        items = body.get("items")
        if not isinstance(items, list) or not items or len(items) > len(DISHES):
            self.send_json(400, {"error": "Your cart is empty or invalid."})
            return
        normalized = []
        seen = set()
        total = 0
        for item in items:
            if not isinstance(item, dict):
                self.send_json(400, {"error": "Your cart contains an invalid item."})
                return
            dish_id, quantity = item.get("dishId"), item.get("quantity")
            if dish_id not in DISHES or type(quantity) is not int or not 1 <= quantity <= 50 or dish_id in seen:
                self.send_json(400, {"error": "Your cart contains an invalid item or quantity."})
                return
            seen.add(dish_id)
            name, price = DISHES[dish_id]
            normalized.append((dish_id, name, quantity, price))
            total += quantity * price
        with db_connection() as db:
            user = self.current_user(db)
            if user is None:
                self.send_json(401, {"error": "Your session has expired. Please log in again."})
                return
            cursor = db.execute("INSERT INTO orders(user_id,total,payment_method) VALUES(?,?,'cash_on_delivery')",
                                (user["id"], total))
            order_id = cursor.lastrowid
            db.executemany("INSERT INTO order_items(order_id,dish_id,name,quantity,unit_price) VALUES(?,?,?,?,?)",
                           [(order_id, *item) for item in normalized])
        self.send_json(201, {"ok": True, "orderId": str(order_id).zfill(6), "total": total})

    def serve_static(self, path: str) -> None:
        allowed = {"/": ("index.html", "text/html; charset=utf-8"),
                   "/index.html": ("index.html", "text/html; charset=utf-8"),
                   "/styles.css": ("styles.css", "text/css; charset=utf-8"),
                   "/app.js": ("app.js", "text/javascript; charset=utf-8")}
        entry = allowed.get(path)
        if not entry:
            self.send_json(404, {"error": "Not found."})
            return
        filename, content_type = entry
        data = (ROOT / filename).read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    initialize_db()
    print(f"Sunday is running at http://{HOST}:{PORT}")
    print(f"SQLite database: {DB_PATH}")
    try:
        ThreadingHTTPServer((HOST, PORT), AppHandler).serve_forever()
    except KeyboardInterrupt:
        print("\nSunday server stopped.")
