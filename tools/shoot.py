"""Open the page, report console errors and take screenshots. Development aid."""
import sys, threading, functools, http.server
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/shots")
OUT.mkdir(parents=True, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_address[1]}/"

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    for name, size, scheme in [("desktop", (1280, 900), "light"), ("phone", (390, 844), "light"), ("dark", (1280, 900), "dark")]:
        page = browser.new_page(viewport={"width": size[0], "height": size[1]}, color_scheme=scheme)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        page.goto(url)
        page.wait_for_timeout(1500)
        page.click("#p-shove-right")
        page.wait_for_timeout(700)
        page.screenshot(path=OUT / f"{name}-pendulum.png", full_page=name != "dark")
        page.click("#tab-motor")
        page.wait_for_timeout(1500)
        page.click("#m-jolt")
        page.wait_for_timeout(600)
        page.screenshot(path=OUT / f"{name}-motor.png", full_page=name != "dark")
        page.click("#tab-scorecard")
        page.wait_for_timeout(300)
        page.screenshot(path=OUT / f"{name}-scorecard.png", full_page=name != "dark")
        overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        print(name, "errors:", errors, "horizontal overflow px:", overflow)
        page.close()
    browser.close()
server.shutdown()
