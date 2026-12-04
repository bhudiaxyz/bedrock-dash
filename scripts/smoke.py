"""
smoke — Playwright browser smoke test against `npm run preview` (http://localhost:5211/bedrock-dash/).

Usage: python scripts/smoke.py [out_dir]   (needs `pip install playwright` + `playwright install chromium`)

Checks, on desktop (1280 x 720), a portrait phone (412 x 860, touch) and a landscape phone
(860 x 412, touch):
  - boot reaches the main menu with every item reachable on screen (the portrait menu scrolls),
    and no page errors occur;
  - New game starts a run and the inbox hatches the digger;
  - moving (keys on desktop, the grab button on touch) works, and the HUD shows the cave;
  - pause opens and resumes.
Screenshots of every step go to out_dir (default: shots/). Software GL is slow, so every check
polls window.__game instead of sleeping for fixed times.
"""

import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = "http://localhost:5211/bedrock-dash/?tier=low"
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "shots")
OUT.mkdir(exist_ok=True)


def run(p, name, viewport, touch):
    browser = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    ctx = browser.new_context(viewport=viewport, has_touch=touch, is_mobile=touch)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script("localStorage.setItem('bd-save', JSON.stringify({best:0,reached:0,seenHelp:true}))")
    page.goto(URL)
    page.wait_for_selector("#boot.ready .menu-btn", timeout=120_000)
    page.wait_for_timeout(800)
    page.screenshot(path=OUT / f"{name}-menu.png")
    # Every item reachable on screen: the portrait menu scrolls in its own window, so each is
    # scrolled into view first (as focus or a swipe would) and must then sit fully on screen.
    for b in page.query_selector_all(".ls-menu .menu-btn"):
        b.evaluate("e => e.scrollIntoView({ block: 'nearest' })")
        box = b.bounding_box()
        assert box and box["y"] >= 0 and box["y"] + box["height"] <= viewport["height"], f"{name}: menu item off screen"
    page.evaluate("document.querySelector('.ls-menu').scrollTop = 0")

    page.click(".ls-menu .menu-btn >> nth=0")
    page.wait_for_function("window.__game && window.__game.alive", timeout=60_000)
    assert page.inner_text("#h-name").startswith("1."), f"{name}: HUD shows the cave"
    page.screenshot(path=OUT / f"{name}-play.png")

    if touch:
        page.dispatch_event("#touch [data-k=snap]", "pointerdown", {"pointerId": 7})
        assert page.evaluate("document.querySelector('#touch [data-k=snap]').classList.contains('on')"), f"{name}: grab button presses"
        page.dispatch_event("body", "pointerup", {"pointerId": 7})
        assert not page.evaluate("document.querySelector('#touch [data-k=snap]').classList.contains('on')"), f"{name}: grab button releases"
    else:
        start = page.evaluate("[window.__game.pc, window.__game.pr]")
        for key in ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]:
            page.keyboard.down(key)
            page.wait_for_function(f"window.__game.pc !== {start[0]} || window.__game.pr !== {start[1]} || window.__game.act === 'push'", timeout=20_000)
            page.keyboard.up(key)
            if page.evaluate(f"window.__game.pc !== {start[0]} || window.__game.pr !== {start[1]}"):
                break
        else:
            raise AssertionError(f"{name}: the digger never moved")
        page.screenshot(path=OUT / f"{name}-moved.png")

    page.keyboard.press("Escape")
    page.wait_for_selector("#pause.open", timeout=10_000)
    page.screenshot(path=OUT / f"{name}-pause.png")
    page.keyboard.press("Escape")
    page.wait_for_selector("#pause:not(.open)", state="attached", timeout=10_000)

    assert not errors, f"{name}: page errors {errors}"
    print(f"{name}: ok")
    browser.close()


with sync_playwright() as p:
    run(p, "desktop", {"width": 1280, "height": 720}, False)
    run(p, "portrait", {"width": 412, "height": 860}, True)
    run(p, "landscape", {"width": 860, "height": 412}, True)
print("smoke: all passed")
