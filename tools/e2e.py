"""Browser checks at desktop and phone widths. Needs Playwright.

    python tools/e2e.py [screenshot-folder]

Serves the repo, drives the real page and fails on any console error,
horizontal overflow or control that does not do what it says.
"""
import functools
import http.server
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
VIEWPORTS = {"desktop": (1280, 900), "laptop": (1024, 700), "phone": (390, 844), "small-phone": (320, 640)}
failures = []


class Quiet(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def log_message(self, *args):
        pass


def check(name, condition, detail=""):
    if not condition:
        failures.append(f"{name} {detail}".strip())
    print(("ok   " if condition else "FAIL ") + name, detail if not condition else "")


def state(page, view, key):
    return page.evaluate(
        f"(() => {{ const s = window.arena.views.{view}.sims().{key};"
        " return {t: s.t, status: s.status, state: [...s.state], force: s.force, volts: s.volts,"
        " delay: s.delay, noise: s.noise, m: s.params.m, J: s.params.J}; })()")


def slide(page, selector, value):
    page.eval_on_selector(selector, "(el, v) => { el.value = v; el.dispatchEvent(new Event('input')); }", str(value))


def run(page, size):
    page.goto(URL)
    page.wait_for_function("window.arena !== undefined")
    page.wait_for_timeout(3500)
    for key in ("pid", "lqr", "net"):
        s = state(page, "pendulum", key)
        check(f"{size}: {key} balances from the starting tilt", s["status"] == "ok" and abs(s["state"][2]) < 0.05, str(s))
    check(f"{size}: the clock runs near real time", 2.5 < state(page, "pendulum", "lqr")["t"] < 4.5,
          str(state(page, "pendulum", "lqr")["t"]))
    shot(page, size, "pendulum")

    # A tap moves every pole by a visible but survivable amount.
    tap = "#p-tap-right" if page.is_visible("#p-tap-right") else "#p-quick-right"
    page.click(tap)
    page.wait_for_timeout(350)
    angles = [state(page, "pendulum", k)["state"][2] for k in ("pid", "lqr", "net")]
    check(f"{size}: a tap disturbs all three", all(abs(a) > 0.01 for a in angles), str(angles))
    page.wait_for_timeout(2500)
    check(f"{size}: all three survive a tap",
          all(state(page, "pendulum", k)["status"] == "ok" for k in ("pid", "lqr", "net")))

    # Dragging on the picture pushes the pole tips. Phones get real touch events.
    page.click("#p-reset")
    page.wait_for_timeout(1500)
    page.locator("#p-stage").scroll_into_view_if_needed()
    box = page.locator("#p-stage").bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + 40
    if page.evaluate("matchMedia('(pointer: coarse)').matches"):
        cdp = page.context.new_cdp_session(page)
        touch = lambda kind, at: cdp.send("Input.dispatchTouchEvent", {
            "type": kind, "touchPoints": [] if kind == "touchEnd" else [{"x": at, "y": y}]})
        touch("touchStart", x)
        for step in range(1, 8):
            touch("touchMove", x + 12 * step)
        release = lambda: touch("touchEnd", 0)
    else:
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 84, y, steps=7)
        release = page.mouse.up
    peak = 0
    for _ in range(12):
        page.wait_for_timeout(40)
        peak = max(peak, abs(state(page, "pendulum", "lqr")["state"][2]))
    release()
    check(f"{size}: dragging the picture pushes", peak > 0.02, f"peak angle {peak}")

    slide(page, "#p-delayMs", 40)
    slide(page, "#p-noise", 5)
    slide(page, "#p-mass", 2)
    s = state(page, "pendulum", "net")
    check(f"{size}: sliders reach the plant", s["delay"] == 4 and s["noise"] == 5 and abs(s["m"] - 0.4) < 1e-9, str(s))
    page.click("#p-normal")
    s = state(page, "pendulum", "net")
    check(f"{size}: back to normal restores them", s["delay"] == 0 and s["noise"] == 0 and abs(s["m"] - 0.2) < 1e-9, str(s))

    page.click("#p-controls button.pause")
    before = state(page, "pendulum", "lqr")["t"]
    page.wait_for_timeout(400)
    check(f"{size}: pause stops time", state(page, "pendulum", "lqr")["t"] == before)
    page.click("#p-controls button.pause")

    page.click("#p-racers-net")
    check(f"{size}: a controller can be hidden", page.get_attribute("#p-racers-net", "aria-pressed") == "false")
    page.click("#p-racers-net")

    page.locator("#card-lqr summary").click()
    gain = page.locator("#card-lqr .formula").nth(1).inner_text()
    slide(page, "#tune-lqr-force-cost", 0.1)
    check(f"{size}: changing LQR costs recomputes the gain",
          page.locator("#card-lqr .formula").nth(1).inner_text() != gain)

    page.click("#tab-motor")
    page.wait_for_timeout(2500)
    for key in ("pid", "lqr"):
        w = state(page, "motor", key)["state"][1]
        check(f"{size}: motor {key} reaches 60 rad/s", abs(w - 60) < 1, str(w))
    w = state(page, "motor", "net")["state"][1]
    check(f"{size}: motor net gets close to 60 rad/s", abs(w - 60) < 6, str(w))
    shot(page, size, "motor")
    slide(page, "#m-load", 0.2)
    page.uncheck("#m-integral")
    page.wait_for_timeout(2000)
    w = state(page, "motor", "lqr")["state"][1]
    check(f"{size}: LQR without integral sags under load", 60 - w > 1, str(w))
    page.check("#m-integral")
    page.wait_for_timeout(2000)
    w = state(page, "motor", "lqr")["state"][1]
    check(f"{size}: with integral it recovers", abs(60 - w) < 1, str(w))
    slide(page, "#m-inertia", 3)
    check(f"{size}: inertia slider reaches the motor", abs(state(page, "motor", "pid")["J"] - 0.003) < 1e-9)

    page.click("#tab-scorecard")
    page.wait_for_selector("#s-body table")
    check(f"{size}: scorecard has both tables", page.locator("#s-body table").count() == 2)
    shot(page, size, "scorecard")

    for tab in ("pendulum", "motor", "scorecard"):
        page.click(f"#tab-{tab}")
        page.wait_for_timeout(100)
        over = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check(f"{size}: no sideways scroll on {tab}", over <= 0, f"{over}px")


def shot(page, size, tab):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=SHOTS / f"{size}-{tab}.png")


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_address[1]}/"

with sync_playwright() as p:
    try:
        browser = p.chromium.launch(channel="chrome")
    except Exception:
        browser = p.chromium.launch()
    for size, (width, height) in VIEWPORTS.items():
        phone = width < 500
        context = browser.new_context(viewport={"width": width, "height": height}, has_touch=phone, is_mobile=phone,
                                      color_scheme="dark" if size == "laptop" else "light")
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        run(page, size)
        check(f"{size}: no console errors", not errors, str(errors))
        context.close()
    browser.close()
server.shutdown()
print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
