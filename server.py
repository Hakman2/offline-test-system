#!/usr/bin/env python3
"""Serve the Offline Test System to devices on the same local network."""

import argparse
from contextlib import contextmanager
import json
import re
import secrets
import socket
import sqlite3
import unicodedata
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit


PROJECT_DIR = Path(__file__).resolve().parent
APP_FILES = {
    "index.html",
    "css/style.css",
    "js/util.js",
    "js/grading.js",
    "js/testdata.js",
    "js/student.js",
    "js/teacher.js",
    "js/main.js",
}
DATABASE = PROJECT_DIR / "offline-tests.sqlite3"
TEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,60}$")
MAX_JSON_BYTES = 5 * 1024 * 1024


def connect_db():
    return sqlite3.connect(str(DATABASE), timeout=10)


@contextmanager
def database():
    db = connect_db()
    try:
        with db:
            yield db
    finally:
        db.close()


def initialize_db():
    with database() as db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS tests ("
            "test_id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, payload TEXT NOT NULL)"
        )
        db.execute(
            "CREATE TABLE IF NOT EXISTS results ("
            "test_code TEXT NOT NULL, index_key TEXT NOT NULL, payload TEXT NOT NULL, "
            "PRIMARY KEY (test_code, index_key))"
        )
        db.execute("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        row = db.execute("SELECT value FROM settings WHERE key = 'admin_code'").fetchone()
        if row is None:
            admin_code = "{:08d}".format(secrets.randbelow(100000000))
            db.execute("INSERT INTO settings (key, value) VALUES ('admin_code', ?)", (admin_code,))
            return admin_code
        return row[0]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PROJECT_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(403, "Directory listing is disabled.")
        return None

    def translate_path(self, path):
        requested = unquote(urlsplit(path).path).lstrip("/")
        if not requested:
            requested = "index.html"
        candidate = (PROJECT_DIR / requested).resolve()
        try:
            relative = candidate.relative_to(PROJECT_DIR).as_posix()
        except ValueError:
            relative = ""
        if relative not in APP_FILES or not candidate.is_file():
            return str(PROJECT_DIR / "__not_found__")
        return str(candidate)

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ValueError("Invalid request length.")
        if length < 1 or length > MAX_JSON_BYTES:
            raise ValueError("Request must contain JSON smaller than 5 MB.")
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ValueError("Request body must be valid JSON.")

    def is_admin(self):
        with database() as db:
            row = db.execute("SELECT value FROM settings WHERE key = 'admin_code'").fetchone()
        supplied = self.headers.get("X-Admin-Code", "")
        return row is not None and secrets.compare_digest(supplied, row[0])

    def do_GET(self):
        path = urlsplit(self.path).path
        test_match = re.fullmatch(r"/api/tests/([0-9]{6})", path)
        results_match = re.fullmatch(r"/api/results/([0-9]{6})", path)
        if test_match:
            with database() as db:
                row = db.execute("SELECT payload FROM tests WHERE code = ?", (test_match.group(1),)).fetchone()
            if row is None:
                self.send_json(404, {"error": "No test uses that access code."})
            else:
                self.send_json(200, {"test": json.loads(row[0])})
            return
        if results_match:
            if not self.is_admin():
                self.send_json(401, {"error": "The host administrator code is required."})
                return
            with database() as db:
                rows = db.execute(
                    "SELECT payload FROM results WHERE test_code = ? ORDER BY index_key",
                    (results_match.group(1),),
                ).fetchall()
            self.send_json(200, {"results": [json.loads(row[0]) for row in rows]})
            return
        super().do_GET()

    def do_POST(self):
        path = urlsplit(self.path).path
        try:
            payload = self.read_json()
        except ValueError as exc:
            self.send_json(400, {"error": str(exc)})
            return

        if path == "/api/tests":
            if not self.is_admin():
                self.send_json(401, {"error": "The host administrator code is required."})
                return
            test = payload.get("test") if isinstance(payload, dict) else None
            if (not isinstance(test, dict) or test.get("format") != "offline-test"
                    or not isinstance(test.get("id"), str)
                    or not TEST_ID_PATTERN.fullmatch(test["id"])
                    or not isinstance(test.get("questions"), list)
                    or not test["questions"] or len(test["questions"]) > 500
                    or not isinstance(test.get("key"), str)):
                self.send_json(400, {"error": "The published test is incomplete or invalid."})
                return
            self.save_test(test)
            return

        result_match = re.fullmatch(r"/api/results/([0-9]{6})", path)
        if result_match:
            self.save_result(result_match.group(1), payload)
            return

        self.send_json(404, {"error": "Unknown API endpoint."})

    def save_test(self, test):
        test_id = test["id"]
        serialized = json.dumps(test, ensure_ascii=False, separators=(",", ":"))
        with database() as db:
            row = db.execute("SELECT code FROM tests WHERE test_id = ?", (test_id,)).fetchone()
            if row is not None:
                code = row[0]
                db.execute("UPDATE tests SET payload = ? WHERE test_id = ?", (serialized, test_id))
            else:
                for _ in range(100):
                    code = "{:06d}".format(secrets.randbelow(1000000))
                    try:
                        db.execute(
                            "INSERT INTO tests (test_id, code, payload) VALUES (?, ?, ?)",
                            (test_id, code, serialized),
                        )
                        break
                    except sqlite3.IntegrityError:
                        existing = db.execute("SELECT code FROM tests WHERE test_id = ?", (test_id,)).fetchone()
                        if existing is not None:
                            code = existing[0]
                            db.execute("UPDATE tests SET payload = ? WHERE test_id = ?", (serialized, test_id))
                            break
                else:
                    self.send_json(503, {"error": "Could not allocate a test code. Please try again."})
                    return
        self.send_json(200, {"code": code})

    def save_result(self, code, payload):
        result = payload.get("result") if isinstance(payload, dict) else None
        if (not isinstance(result, dict) or result.get("format") != "offline-test-result"
                or not isinstance(result.get("testId"), str)
                or not isinstance(result.get("name"), str) or not result["name"].strip()
                or not isinstance(result.get("index"), str) or not result["index"].strip()):
            self.send_json(400, {"error": "The submitted result is incomplete or invalid."})
            return
        with database() as db:
            test_row = db.execute("SELECT test_id FROM tests WHERE code = ?", (code,)).fetchone()
            if test_row is None:
                self.send_json(404, {"error": "No test uses that access code."})
                return
            if result["testId"] != test_row[0]:
                self.send_json(400, {"error": "This result does not belong to that test."})
                return
            normalized_index = " ".join(unicodedata.normalize("NFKC", result["index"]).casefold().split())
            index_key = "".join(normalized_index.lstrip("\"'`").rstrip(".,;:!?\"'`").strip().split())
            serialized = json.dumps(result, ensure_ascii=False, separators=(",", ":"))
            try:
                db.execute(
                    "INSERT INTO results (test_code, index_key, payload) VALUES (?, ?, ?)",
                    (code, index_key, serialized),
                )
            except sqlite3.IntegrityError:
                row = db.execute(
                    "SELECT payload FROM results WHERE test_code = ? AND index_key = ?",
                    (code, index_key),
                ).fetchone()
                if row is not None and json.loads(row[0]) == result:
                    self.send_json(200, {"saved": True, "duplicate": True})
                    return
                self.send_json(409, {"error": "A result has already been submitted for this index number."})
                return
        self.send_json(201, {"saved": True})


def local_ipv4_addresses():
    addresses = set()
    try:
        for result in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            address = result[4][0]
            if not address.startswith("127.") and not address.startswith("169.254."):
                addresses.add(address)
    except socket.gaierror:
        pass
    return sorted(addresses)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000, help="TCP port to serve on (default: 8000)")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("--port must be between 1 and 65535")

    try:
        server = ThreadingHTTPServer(("0.0.0.0", args.port), Handler)
    except OSError as exc:
        parser.error("could not listen on port {}: {}".format(args.port, exc))

    admin_code = initialize_db()
    print("Offline Test System is available on this computer and its local network:")
    print("  This computer: http://127.0.0.1:{}/".format(args.port))
    addresses = local_ipv4_addresses()
    for address in addresses:
        print("  Other devices: http://{}:{}/".format(address, args.port))
    if not addresses:
        print("  Find this computer's Wi-Fi/Ethernet IPv4 address with ipconfig,")
        print("  then open http://<IPv4-address>:{}/ on other devices.".format(args.port))
    print("Host administrator code (keep private): {}".format(admin_code))
    print("Keep this window open. Press Ctrl+C to stop the server.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping the server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
