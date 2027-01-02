"""Optional local Chromium end-to-end test. Uses synthetic entries and blocks all external requests."""
import json
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import time
import urllib.request
from urllib.parse import urlparse, parse_qs

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
CHROMIUM = os.environ.get("PRIME24_CHROMIUM") or shutil.which("chromium") or shutil.which("google-chrome")
if not CHROMIUM:
    raise SystemExit("Install Chromium and the Python Playwright package to run this test")

def fill(form, suffix):
    form.locator('[name=name]').fill(f"Synthetic {suffix}")
    form.locator('[name=email]').fill(f"{suffix}@example.test")
    form.locator('[name=business]').fill("Fictional business")
    form.locator('[name=message]').fill("Our fictional incoming request workflow needs a clear owner and next action.")

def count(path):
    with sqlite3.connect(path) as database:
        return database.execute("SELECT COUNT(*) FROM inquiries").fetchone()[0]

def no_horizontal_overflow(page):
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "Horizontal overflow"

def screenshot(form, filename):
    directory = os.environ.get("PRIME24_QA_ARTIFACTS")
    if directory:
        Path(directory).mkdir(parents=True, exist_ok=True)
        form.screenshot(path=str(Path(directory) / filename), animations="disabled")

def run(base, path):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROMIUM, headless=True, args=["--no-sandbox"])
        desktop = browser.new_context(viewport={"width":1440,"height":900})
        desktop.grant_permissions(["clipboard-read", "clipboard-write"], origin=base)
        mobile = browser.new_context(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True,
                                     device_scale_factor=1)
        mobile.grant_permissions(["clipboard-read", "clipboard-write"], origin=base)
        external = []
        def guarded(route):
            if route.request.url.startswith(base + "/"):
                route.continue_()
            else:
                external.append(route.request.url)
                route.abort()
        for context in (desktop, mobile):
            context.route("**/*", guarded)
        errors = []
        page = desktop.new_page()
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.goto(base + "/")
        form = page.locator("#inquiry-form")
        expect(form.get_by_role("button",name="Submit test inquiry")).to_be_visible()
        no_horizontal_overflow(page)
        screenshot(form, "Prime24-intake-desktop.png")
        # Required/native validation: no request on an empty form.
        form.get_by_role("button",name="Submit test inquiry").click()
        assert count(path) == 0
        fill(form, "desktop")
        # Two synchronous submit events model a double click; only one accepted row.
        form.evaluate("(form) => {const button=form.querySelector('button[type=submit]');form.requestSubmit(button);form.requestSubmit(button);}")
        expect(form.locator("#form-status")).to_contain_text("Test inquiry stored locally. Nothing was emailed.")
        receipt = form.locator("#form-status").inner_text().split("Reference: ")[1]
        with sqlite3.connect(path) as db:
            assert db.execute("SELECT receipt_id FROM inquiries").fetchone()[0] == receipt
        expect(form.locator('[name=name]')).to_have_value("")
        assert count(path) == 1
        screenshot(form, "Prime24-intake-desktop-confirmed.png")
        print("PASS desktop homepage: native validation, duplicate click, durable receipt, cleared after acceptance")

        phone = mobile.new_page()
        phone.on("pageerror", lambda exc: errors.append(str(exc)))
        phone.goto(base + "/contact/#assessment")
        form = phone.locator("#inquiry-form")
        assert "free workflow review" in form.locator('[name=message]').input_value()
        no_horizontal_overflow(phone)
        fill(form, "mobile")
        captured_keys = []
        def lost_response(route):
            captured_keys.append(route.request.post_data_json["idempotency_key"])
            result = route.fetch()
            assert result.ok, "Expected server to store before response loss"
            route.fulfill(status=503, content_type="application/json", body='{"ok":false}')
        phone.route("**/api/inquiries", lost_response)
        form.get_by_role("button",name="Submit test inquiry").click()
        expect(form.locator("#form-status")).to_contain_text("We could not confirm receipt")
        expect(form.locator('[name=name]')).to_have_value("Synthetic mobile")
        assert count(path) == 2
        screenshot(form, "Prime24-intake-mobile-retry.png")
        phone.unroute("**/api/inquiries", lost_response)
        def capture_retry(route):
            captured_keys.append(route.request.post_data_json["idempotency_key"])
            route.continue_()
        phone.route("**/api/inquiries", capture_retry)
        form.get_by_role("button",name="Submit test inquiry").click()
        expect(form.locator("#form-status")).to_contain_text("Test inquiry stored locally")
        assert len(captured_keys) == 2 and captured_keys[0] == captured_keys[1]
        assert count(path) == 2, "Retry must not duplicate durably stored inquiry"
        phone.unroute("**/api/inquiries", capture_retry)
        screenshot(form, "Prime24-intake-mobile-confirmed.png")
        print("PASS mobile contact: assessment prefill, lost response after real storage, same-key retry, no duplicate")

        fill(form, "fallback")
        def false_success(route):
            route.fulfill(status=200, content_type="application/json", body='{"ok":true}')
        phone.route("**/api/inquiries", false_success)
        form.get_by_role("button",name="Submit test inquiry").click()
        expect(form.locator("#form-status")).to_contain_text("We could not confirm receipt")
        expect(form.locator('[name=email]')).to_have_value("fallback@example.test")
        assert count(path) == 2
        form.get_by_role("button",name="Copy message").click()
        expect(form.locator("#form-status")).to_contain_text("Message copied")
        copied = phone.evaluate("navigator.clipboard.readText()")
        assert "fallback@example.test" in copied and "darnley.weekes@gmail.com" in copied
        # The external route is blocked. Confirm it would open a draft, never send.
        with phone.expect_request(lambda request: request.url.startswith("https://mail.google.com/mail/")) as navigation:
            form.get_by_role("button",name="Open in Gmail").click()
        query = parse_qs(urlparse(navigation.value.url).query)
        assert query["view"] == ["cm"] and query["to"] == ["darnley.weekes@gmail.com"]
        assert "fallback@example.test" in query["body"][0]
        phone.unroute("**/api/inquiries", false_success)
        print("PASS mobile: malformed success rejected; copy and Gmail fallback preserved")

        fallback = desktop.new_page()
        fallback.on("pageerror", lambda exc: errors.append(str(exc)))
        fallback.route("**/intake-config.js*", lambda route: route.fulfill(
            content_type="text/javascript", body="window.Prime24IntakeConfig={endpoint:'',mode:'disabled'};"))
        fallback.goto(base + "/contact/")
        form = fallback.locator("#inquiry-form")
        expect(form.get_by_role("button", name="Use my email app")).to_be_visible()
        expect(form.get_by_role("button", name="Submit test inquiry")).to_have_count(0)
        fill(form, "disabled")
        form.get_by_role("button",name="Copy message").click()
        expect(form.locator("#form-status")).to_contain_text("Message copied")
        assert count(path) == 2
        no_horizontal_overflow(fallback)
        assert not errors, errors
        print("PASS production-disabled fallback and no page JavaScript errors")
        browser.close()

with tempfile.TemporaryDirectory(prefix="prime24-intake-e2e-") as directory:
    path = Path(directory) / "synthetic-queue.sqlite"
    with socket.socket() as reservation:
        reservation.bind(("127.0.0.1", 0))
        port = str(reservation.getsockname()[1])
    base = "http://127.0.0.1:" + port
    env = dict(os.environ, PORT=port, PRIME24_TEST_DB=str(path))
    process = subprocess.Popen(["node","intake-server/server.mjs","--preview"], cwd=ROOT, env=env,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        for _ in range(50):
            try:
                with urllib.request.urlopen(base + "/contact/", timeout=0.25):
                    break
            except OSError:
                time.sleep(0.1)
        else:
            raise RuntimeError("Local preview failed to start")
        run(base, path)
    finally:
        process.terminate()
        try: process.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.communicate()
