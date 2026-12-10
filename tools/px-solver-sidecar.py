#!/usr/bin/env python3
"""PX press-and-hold solver sidecar -- wafer's BrowserSolver without wafer's HTTP client.

Input : URL + challenge type + proxy + timeout.
Output: one JSON object on stdout (cookies, user_agent, final status, body path).

Requires: Python 3.12+, `wafer-py[browser]` (patchright + chromium), Xvfb for headed runs.
Never imports wreq: only wafer.browser.BrowserSolver is used.

    python3 px-solver-sidecar.py --url https://example.com --proxy http://TOKEN:@host:port \
        --out /tmp/body.bin --timeout 90

Exit codes: 0 solved (2xx body captured), 1 not solved, 2 usage/environment error.
"""
import argparse
import json
import math
import os
import random
import re
import subprocess
import sys
import time
import traceback

# Challenge types routed to the slider/grid branch instead of press-and-hold.
SLIDER_TYPES = {"slider", "px-slider", "px_slider", "geetest", "drag"}

# GeeTest v4 selectors, plus the result/question nodes used to classify the
# challenge.  Override any of them with --bg-selector / --piece-selector /
# --handle-selector / --track-selector for a vendor that is not GeeTest.
SLIDER_SELECTORS = {
    "bg": ".geetest_bg",
    "piece": ".geetest_slice_bg",
    "handle": ".geetest_btn",
    "track": ".geetest_track",
    "result": ".geetest_result_tips",
    "question": ".geetest_ques_tips",
}

# Records mousedown/mouseup/mousemove so the reported drag timing is measured
# on the page, not inferred from the replay call's wall clock (which also
# includes the approach hover).
_DRAG_PROBE_JS = """
window.__pxDragProbe = {down: 0, up: 0, moves: 0, downs: 0};
addEventListener('mousedown', function () {
    var p = window.__pxDragProbe;
    p.downs += 1;
    if (!p.down) p.down = performance.now();
}, true);
addEventListener('mouseup', function () {
    var p = window.__pxDragProbe;
    if (p.down && !p.up) p.up = performance.now();
}, true);
addEventListener('mousemove', function () {
    var p = window.__pxDragProbe;
    if (p.down && !p.up) p.moves += 1;
}, true);
"""


def _shoot(page, evidence_dir, tag):
    """Save a screenshot and return its path (None if the shot failed)."""
    path = os.path.join(evidence_dir, tag + ".png")
    try:
        page.screenshot(path=path)
        return path
    except Exception:
        return None


def _click(page, selector, timeout_ms=5000):
    """Click a selector: real pointer click first, JS click as fallback.

    Demo pages put a nav overlay above the widget, so a real click is
    intercepted while element.click() still reaches the handler.  Returns
    'pointer', 'js', or None.
    """
    try:
        page.locator(selector).first.click(timeout=timeout_ms)
        return "pointer"
    except Exception:
        pass
    try:
        locator = page.locator(selector).first
        if locator.count() == 0:
            return None
        locator.evaluate("(e) => e.click()")
        return "js"
    except Exception:
        return None


def _attach_image_capture(page):
    """Record image responses by URL, so puzzle PNGs can be reused later."""
    captured = {}

    def _on_response(response):
        try:
            ctype = response.headers.get("content-type", "")
            if "image" not in ctype:
                return
            body = response.body()
            if body:
                captured[response.url] = body
        except Exception:
            pass

    page.on("response", _on_response)
    return captured


def _css_background_url(page, selector):
    return page.evaluate(
        """(sel) => {
            const e = document.querySelector(sel);
            if (!e) return null;
            const bg = getComputedStyle(e).backgroundImage || '';
            if (!bg || bg === 'none') return null;
            const m = bg.match(/url\\("?([^"\\)]+)"?\\)/);
            return m ? m[1] : null;
        }""",
        selector,
    )


def _image_bytes(page, url, captured):
    """Bytes for a puzzle image: response capture, page fetch, then curl."""
    if not url:
        return None
    if url in captured:
        return captured[url]
    if url.startswith("data:"):
        import base64

        try:
            return base64.b64decode(url.split(",", 1)[1])
        except Exception:
            return None
    try:
        raw = page.evaluate(
            """async (u) => {
                try {
                    const r = await fetch(u);
                    const b = await r.arrayBuffer();
                    return Array.from(new Uint8Array(b));
                } catch (e) { return null; }
            }""",
            url,
        )
        if raw:
            return bytes(raw)
    except Exception:
        pass
    try:
        out = subprocess.run(["curl", "-sL", "-m", "15", url], capture_output=True)
        if out.returncode == 0 and out.stdout:
            return out.stdout
    except Exception:
        pass
    return None


def _slider_geometry(page, sels):
    """Handle box, track width and rendered background width."""
    return page.evaluate(
        """([h, t, b, p]) => {
            const handle = document.querySelector(h);
            const track = document.querySelector(t);
            const bg = document.querySelector(b);
            const piece = document.querySelector(p);
            if (!handle || !track || !bg) return null;
            const r = handle.getBoundingClientRect();
            const br = bg.getBoundingClientRect();
            const pr = piece ? piece.getBoundingClientRect() : null;
            return {
                handle: {x: r.x, y: r.y, width: r.width, height: r.height},
                trackWidth: track.offsetWidth,
                bgWidth: bg.offsetWidth,
                bgRect: {x: br.x, y: br.y, width: br.width, height: br.height},
                pieceRect: pr ? {x: pr.x, y: pr.y, width: pr.width, height: pr.height} : null,
            };
        }""",
        [sels["handle"], sels["track"], sels["bg"], sels["piece"]],
    )


def _result_state(page, sels):
    """Read the widget's result nodes: tips text/class and widget presence."""
    return page.evaluate(
        """([res, bg]) => {
            const out = {tips_text: null, tips_class: null, bg_visible: false, question: null};
            const el = document.querySelector(res);
            if (el) {
                out.tips_text = (el.innerText || '').trim();
                out.tips_class = el.className ? el.className.toString() : '';
            }
            const b = document.querySelector(bg);
            out.bg_visible = !!(b && b.offsetWidth > 0);
            return out;
        }""",
        [sels["result"], sels["bg"]],
    )


def _human_track(distance, duration):
    """Smoothstep drag: slow start, fast middle, decelerating release.

    Same idea as the pyclick/PyTweening ease-in-out curve, without the
    dependency: a cubic smoothstep in x plus a few pixels of vertical drift.
    Used because the recorded corpus is a slow puzzle trace (3-5s for a
    180px drag) and the demo rejects those; a 0.8-1.1s eased drag passed.
    """
    points = max(30, int(duration * 60))
    out = []
    for i in range(1, points + 1):
        t = i / points
        eased = 3 * t * t - 2 * t * t * t
        out.append((distance * eased,
                    math.sin(t * math.pi * 3) * random.uniform(0.3, 1.6)))
    return out


class _MouseTimer:
    """page.mouse wrapper for the slider drag.

    Two jobs:
    * timestamp the pressed phase, so the reported drag duration is the
      mousedown->mouseup window and not the approach hover;
    * keep the press and the release on the handle.  The recorded corpus
      wanders vertically by up to a third of the drag distance and 6 of the
      26 puzzle traces release past their target (rx up to 1.074); replayed
      as-is on a 180px drag that is a 50px vertical excursion and a piece
      dropped past the notch.  The x *timing* curve still comes from the
      recording; only the geometry is constrained.
    """

    def __init__(self, mouse, start_x, start_y, end_x, end_y, wobble=4.0):
        self._mouse = mouse
        self._start_x = start_x
        self._start_y = start_y
        self._end_x = end_x
        self._end_y = end_y
        self._wobble = wobble
        self.pressed = False
        self.down_at = None
        self.up_at = None
        self.moves = 0

    def __getattr__(self, name):
        return getattr(self._mouse, name)

    def move(self, x, y):
        if self.pressed:
            lo, hi = sorted((self._start_x, self._end_x))
            x = min(max(x, lo), hi)
            dy = min(max(y - self._start_y, -self._wobble), self._wobble)
            y = self._start_y + dy
            self.moves += 1
        return self._mouse.move(x, y)

    def down(self, *a, **kw):
        # Press on the handle itself, whatever the recording's hover row said.
        self._mouse.move(self._start_x, self._start_y)
        self.pressed = True
        self.down_at = time.monotonic()
        return self._mouse.down(*a, **kw)

    def up(self, *a, **kw):
        # Release exactly at the computed target, not at the recording's rx.
        if self.pressed:
            self._mouse.move(self._end_x, self._end_y)
        self.pressed = False
        self.up_at = time.monotonic()
        return self._mouse.up(*a, **kw)


class _PageProxy:
    """page with a timing mouse; everything else delegates."""

    def __init__(self, page, mouse):
        self._page = page
        self.mouse = mouse

    def __getattr__(self, name):
        return getattr(self._page, name)


def solve_slider(args, out_path):
    """Optional slider-puzzle branch: locate the notch, drag, verify on-page.

    Same browser configuration as the press-and-hold path (headed/Xvfb,
    hardened launch args, same proxy handling); different challenge handler.
    The drag itself replays wafer's recorded human drag corpus through
    ``BrowserSolver._replay_drag`` -- no synthetic linear drag.
    """
    started = time.time()
    sels = dict(SLIDER_SELECTORS)
    for key, value in (
        ("bg", args.bg_selector), ("piece", args.piece_selector),
        ("handle", args.handle_selector), ("track", args.track_selector),
    ):
        if value:
            sels[key] = value

    evidence_dir = args.evidence_dir or os.path.join(
        os.environ.get("TMPDIR", "/tmp"), "px-slider-evidence")
    os.makedirs(evidence_dir, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")

    result = {
        "ok": False, "mode": "slider", "url": args.url,
        "challenge_type": args.challenge_type, "headless": bool(args.headless),
        "evidence_dir": evidence_dir, "screenshots": [],
    }

    try:
        from patchright.sync_api import sync_playwright
        from wafer.browser import hardened_launch_config, harden_page
        from wafer.browser._solver import BrowserSolver, _playwright_proxy
        from wafer.browser._cv import find_notch
    except Exception as exc:
        result["error"] = f"import failed: {type(exc).__name__}: {exc}"
        print(json.dumps(result))
        return 2

    # Empty --proxy means a direct connection (demo pages, no proxy pool).
    proxy = args.proxy or None

    # Recordings-only solver: constructed but never navigated, so no second
    # browser is launched.  It provides the replay methods used below.
    solver = None
    browser = None
    try:
        solver = BrowserSolver(headless=args.headless, proxy=proxy,
                               timezone=args.timezone)
        solver._ensure_recordings()
        if not getattr(solver, "_drag_recordings", None):
            result["error"] = "no drag recordings available in the wafer package"
            print(json.dumps(result))
            return 2

        with sync_playwright() as pw:
            cfg = hardened_launch_config(headless=args.headless, proxied=bool(proxy))
            launch_kwargs = {
                "headless": args.headless,
                "args": list(cfg.args),
                "ignore_default_args": list(cfg.ignore_default_args),
                "timeout": 45000,
            }
            if proxy:
                launch_kwargs["proxy"] = _playwright_proxy(proxy)
            if args.timezone:
                launch_kwargs["env"] = {**os.environ, "TZ": args.timezone}
            browser = pw.chromium.launch(**launch_kwargs)
            context = browser.new_context(
                locale="en-US",
                timezone_id=args.timezone,
                viewport={"width": 1280, "height": 900},
            )
            page = context.new_page()
            try:
                harden_page(page, headless=args.headless)
            except Exception:
                pass
            page.add_init_script(_DRAG_PROBE_JS)
            captured = _attach_image_capture(page)

            page.goto(args.url, wait_until="domcontentloaded", timeout=45000)
            result["page_title"] = page.title()

            # Optional pre-clicks: demo pages hide the widget behind a tab and
            # a "Click to verify" button.  A real site needs none.  The tab
            # click is retried because the demo's React handlers attach late
            # and an early click is silently dropped.
            result["clicks"] = []
            rounds = 3 if args.click else 1
            vendor = None
            question = ""
            for round_index in range(rounds):
                for selector in args.click or []:
                    try:
                        page.wait_for_selector(selector, timeout=15000)
                    except Exception:
                        pass
                    how = _click(page, selector)
                    result["clicks"].append(
                        {"round": round_index, "selector": selector, "how": how})
                    page.wait_for_timeout(800)

                deadline = time.time() + (args.wait_widget if round_index == rounds - 1 else 5.0)
                while time.time() < deadline:
                    try:
                        if (page.locator(sels["bg"]).count()
                                and page.locator(sels["piece"]).count()):
                            vendor = "slider"
                            break
                        question = page.evaluate(
                            "(s) => { const e = document.querySelector(s); return e ? (e.innerText || '').trim() : ''; }",
                            sels["question"],
                        )
                        if question and page.locator(sels["bg"]).count() == 0:
                            break
                    except Exception:
                        pass
                    page.wait_for_timeout(500)
                if vendor:
                    break

            if vendor is None and question:
                result["outcome"] = "unsupported"
                result["challenge_kind"] = "grid"
                result["question"] = question[:200]
                result["note"] = "grid/icon challenge: needs a classifier model; not attempted"
                result["screenshots"].append(_shoot(page, evidence_dir, f"{stamp}-grid"))
                result["elapsed_s"] = round(time.time() - started, 1)
                print(json.dumps(result, ensure_ascii=False))
                return 1

            if vendor is None:
                result["outcome"] = "not_applicable"
                result["note"] = "no slider puzzle presented within the wait window"
                result["screenshots"].append(_shoot(page, evidence_dir, f"{stamp}-no-widget"))
                result["ok"] = True
                result["elapsed_s"] = round(time.time() - started, 1)
                print(json.dumps(result, ensure_ascii=False))
                return 0

            page.wait_for_timeout(600)  # let the piece image settle
            result["screenshots"].append(_shoot(page, evidence_dir, f"{stamp}-widget"))

            bg_url = _css_background_url(page, sels["bg"])
            piece_url = _css_background_url(page, sels["piece"])
            result["bg_url"] = bg_url
            result["piece_url"] = piece_url
            bg_png = _image_bytes(page, bg_url, captured)
            piece_png = _image_bytes(page, piece_url, captured)
            if not bg_png or not piece_png:
                result["outcome"] = "failed"
                result["error"] = "could not obtain puzzle images"
                result["elapsed_s"] = round(time.time() - started, 1)
                print(json.dumps(result, ensure_ascii=False))
                return 1

            x_offset, confidence = find_notch(bg_png, piece_png)
            import struct
            bg_w = struct.unpack(">I", bg_png[16:20])[0]
            piece_w = struct.unpack(">I", piece_png[16:20])[0]
            result["gap_x_native"] = int(x_offset)
            result["cv_confidence"] = round(float(confidence), 3)
            result["bg_native_w"] = int(bg_w)
            result["piece_native_w"] = int(piece_w)

            geom = _slider_geometry(page, sels)
            if not geom:
                result["outcome"] = "failed"
                result["error"] = "could not read slider geometry"
                result["elapsed_s"] = round(time.time() - started, 1)
                print(json.dumps(result, ensure_ascii=False))
                return 1
            handle = geom["handle"]
            result["handle_box"] = {k: round(v, 1) for k, v in handle.items()}
            result["track_width"] = geom["trackWidth"]
            result["bg_rendered_width"] = geom["bgWidth"]

            handle_cx = handle["x"] + handle["width"] / 2
            handle_cy = handle["y"] + handle["height"] / 2
            # The widget is CSS-scaled (rendered bg width < image width), and
            # the pointer moves in screen pixels.  Convert the CV offset in
            # image pixels to screen pixels, then measure the travel from the
            # piece's own on-screen start rather than assuming it sits at 0.
            bg_rect = geom.get("bgRect") or {"x": 0, "width": geom["bgWidth"]}
            scale = bg_rect["width"] / bg_w if bg_w else 1.0
            piece_rect = geom.get("pieceRect")
            piece_start_x = piece_rect["x"] if piece_rect else bg_rect["x"]
            max_slide = geom["trackWidth"] * scale - handle["width"]
            target = (bg_rect["x"] + x_offset * scale) - piece_start_x
            target = max(0.0, min(target, max_slide))
            result["widget_scale"] = round(scale, 3)
            result["bg_rendered_width"] = round(bg_rect["width"], 1)
            result["max_slide_px"] = round(max_slide, 1)
            if bg_w <= piece_w or max_slide <= 0:
                result["outcome"] = "failed"
                result["error"] = f"invalid geometry bg={bg_w} piece={piece_w} max_slide={max_slide}"
                result["elapsed_s"] = round(time.time() - started, 1)
                print(json.dumps(result, ensure_ascii=False))
                return 1
            result["drag_px"] = round(target, 1)

            # Keep the raw puzzle images plus a marked-up copy, so the CV
            # offset can be checked by eye after the run.
            try:
                with open(os.path.join(evidence_dir, f"{stamp}-bg.png"), "wb") as fh:
                    fh.write(bg_png)
                with open(os.path.join(evidence_dir, f"{stamp}-piece.png"), "wb") as fh:
                    fh.write(piece_png)
                import cv2
                import numpy as np
                marked = cv2.imdecode(np.frombuffer(bg_png, dtype=np.uint8), cv2.IMREAD_COLOR)
                if marked is not None:
                    cv2.line(marked, (int(x_offset), 0), (int(x_offset), marked.shape[0]),
                             (0, 0, 255), 2)
                    cv2.imwrite(os.path.join(evidence_dir, f"{stamp}-notch.png"), marked)
                    result["screenshots"].append(
                        os.path.join(evidence_dir, f"{stamp}-notch.png"))
            except Exception:
                pass

            viewport = page.evaluate("() => [innerWidth, innerHeight]")
            idle_x = viewport[0] * 0.45
            idle_y = viewport[1] * 0.55
            page.mouse.move(idle_x, idle_y)

            timer = _MouseTimer(page.mouse, handle_cx, handle_cy,
                                handle_cx + target, handle_cy)
            timed_page = _PageProxy(page, timer)
            t0 = time.time()
            if args.drag_path == "recorded":
                replay_ok = solver._replay_drag(
                    timed_page, handle_cx, handle_cy, handle_cx + target, handle_cy,
                    approach_from=(idle_x, idle_y), telemetry_label="px-slider",
                )
            else:
                # Approach the handle with real movement: the widget sees
                # pointermove before pointerdown, the way a person arrives.
                page.mouse.move(handle_cx - random.randint(90, 150),
                                handle_cy + random.randint(40, 90))
                page.wait_for_timeout(random.randint(120, 260))
                for step in range(1, 7):
                    page.mouse.move(handle_cx - (6 - step) * random.uniform(10, 22),
                                    handle_cy + (6 - step) * random.uniform(3, 9))
                    page.wait_for_timeout(random.randint(12, 30))
                page.mouse.move(handle_cx, handle_cy)
                page.wait_for_timeout(random.randint(90, 180))
                timer.down()
                duration = random.uniform(0.75, 1.15)
                for dx, dy in _human_track(target, duration):
                    timer.move(handle_cx + dx, handle_cy + dy)
                    time.sleep(duration / max(30, int(duration * 60)))
                timer.up()
                replay_ok = True
                result["drag_curve"] = "smoothstep"
            result["replay_s"] = round(time.time() - t0, 2)
            try:
                after = _slider_geometry(page, sels)
                if after:
                    result["piece_after"] = {
                        "x": round(after["pieceRect"]["x"], 1) if after.get("pieceRect") else None,
                        "y": round(after["pieceRect"]["y"], 1) if after.get("pieceRect") else None,
                        "bg_x": round(after["bgRect"]["x"], 1),
                    }
            except Exception:
                pass
            result["replay_ok"] = bool(replay_ok)
            result["recording"] = getattr(solver, "_last_drag_recording_name", None)
            if timer.down_at is not None and timer.up_at is not None:
                result["drag_ms"] = round((timer.up_at - timer.down_at) * 1000, 1)
                result["drag_moves"] = timer.moves

            # Verify on the page: the widget's own success/fail marker is the
            # only thing that counts as a pass.  A widget that merely closed
            # without a marker is "unverified", never "solved".
            state = None
            verdict = None
            seen_success = None
            for _ in range(20):
                page.wait_for_timeout(400)
                try:
                    state = _result_state(page, sels)
                except Exception:
                    state = None
                if state:
                    text = (state.get("tips_text") or "").lower()
                    cls = (state.get("tips_class") or "").lower()
                    if "success" in cls or "success" in text or "通过" in text:
                        seen_success = state
                        verdict = True
                        break
                    if "fail" in cls or "fail" in text or "错误" in text or "失败" in text:
                        verdict = False
                        break
                    if state.get("bg_visible") is False and not text:
                        break

            page.wait_for_timeout(300)
            result["result_state"] = state or seen_success
            result["screenshots"].append(_shoot(page, evidence_dir, f"{stamp}-result"))
            try:
                if page.locator(sels["bg"]).count():
                    page.locator(sels["bg"]).first.screenshot(
                        path=os.path.join(evidence_dir, f"{stamp}-puzzle.png"))
                    result["screenshots"].append(
                        os.path.join(evidence_dir, f"{stamp}-puzzle.png"))
            except Exception:
                pass
            result["outcome"] = "solved" if verdict else ("failed" if verdict is False else "unverified")
            result["ok"] = bool(verdict)
            result["elapsed_s"] = round(time.time() - started, 1)

            evidence_path = os.path.join(evidence_dir, f"{stamp}-attempt.json")
            with open(evidence_path, "w") as fh:
                json.dump(result, fh, ensure_ascii=False, indent=1)
            result["evidence_json"] = evidence_path
            print(json.dumps(result, ensure_ascii=False))
            return 0 if verdict else 1
    except Exception as exc:
        result["error"] = f"{type(exc).__name__}: {exc}"
        result["traceback"] = traceback.format_exc(limit=3)
        result["elapsed_s"] = round(time.time() - started, 1)
        print(json.dumps(result, ensure_ascii=False))
        return 1
    finally:
        try:
            if browser is not None:
                browser.close()
        except Exception:
            pass
        try:
            if solver is not None:
                solver.close()
        except Exception:
            pass


def main() -> int:
    ap = argparse.ArgumentParser(description="Solve a PX (or other) browser challenge and return cookies + body.")
    ap.add_argument("--url", required=True, help="page to open")
    ap.add_argument("--challenge-type", default="perimeterx",
                    help="perimeterx (default), kasada, datadome, cloudflare, akamai, ...")
    ap.add_argument("--proxy", required=True, help="http://USER:PASS@host:port (empty password allowed)")
    ap.add_argument("--timeout", type=float, default=90.0, help="end-to-end budget in seconds (default 90)")
    ap.add_argument("--solve-timeout", type=float, default=60.0, help="browser solve budget (default 60)")
    ap.add_argument("--out", default=None, help="write the captured body here (default: <tmp>/px-body.bin)")
    ap.add_argument("--timezone", default=None, help="browser timezone, e.g. Europe/London")
    ap.add_argument("--headless", action="store_true",
                    help="NOT recommended: press-and-hold fails headless in our tests")
    ap.add_argument("--cookies", default=None, help="JSON file with a Playwright cookie list to start from")
    ap.add_argument("--no-preflight", action="store_true",
                    help="skip the cheap curl probe that returns early when no challenge is present")
    ap.add_argument("--click", action="append", default=[], metavar="SELECTOR",
                    help="slider mode: click this selector before waiting for the widget (repeatable)")
    ap.add_argument("--wait-widget", type=float, default=20.0,
                    help="slider mode: seconds to wait for the puzzle widget (default 20)")
    ap.add_argument("--evidence-dir", default=None,
                    help="slider mode: directory for screenshots and the attempt JSON")
    ap.add_argument("--drag-path", choices=("human", "recorded"), default="human",
                    help="slider mode: eased smoothstep drag (default) or wafer's recorded corpus")
    ap.add_argument("--bg-selector", default=None, help="slider mode: background image selector")
    ap.add_argument("--piece-selector", default=None, help="slider mode: puzzle piece selector")
    ap.add_argument("--handle-selector", default=None, help="slider mode: drag handle selector")
    ap.add_argument("--track-selector", default=None, help="slider mode: slider track selector")
    args = ap.parse_args()

    if not os.environ.get("DISPLAY") and not args.headless:
        print(json.dumps({"ok": False, "error": "no DISPLAY: run under xvfb-run (headed is required for PX)"}))
        return 2

    out_path = args.out or os.path.join(os.environ.get("TMPDIR", "/tmp"), "px-body.bin")

    if args.challenge_type.lower() in SLIDER_TYPES:
        return solve_slider(args, out_path)
    started = time.time()
    result = {
        "ok": False, "url": args.url, "challenge_type": args.challenge_type,
        "headless": bool(args.headless), "body_path": None,
    }
    try:
        from wafer.browser import BrowserSolver
    except Exception as exc:  # missing extra / wrong Python
        result["error"] = f"import wafer.browser failed: {type(exc).__name__}: {exc}"
        print(json.dumps(result))
        return 2

    cookies = None
    if args.cookies:
        with open(args.cookies) as fh:
            cookies = json.load(fh)

    # Cheap preflight: one plain request through the same proxy. If the page comes back
    # 2xx with no challenge marker, there is nothing for the browser to solve.
    if not args.no_preflight:
        try:
            probe = subprocess.run(
                ["curl", "-sL", "-m", "25", "--compressed", "-o", "-", "-w", "\n%{http_code}",
                 "--proxy", args.proxy, "-A", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                 "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36", args.url],
                capture_output=True)
            raw = probe.stdout.decode("utf-8", "replace")
            body, _, code = raw.rpartition("\n")
            markers = re.search(r"px-captcha|_pxAppId|client\.perimeterx|captcha-delivery|"
                                r"x-kpsdk|_abck|datadome|Verifying your connection|Client Challenge",
                                body, re.I)
            result["preflight"] = {"status": code.strip(), "bytes": len(body), "challenge_marker": bool(markers)}
            if code.strip().startswith("2") and not markers:
                with open(out_path, "wb") as fh:
                    fh.write(body.encode("utf-8"))
                result.update({"ok": True, "status": int(code.strip()), "body_bytes": len(body),
                               "body_path": out_path, "solved": False,
                               "note": "no challenge presented; body is the plain response",
                               "elapsed_s": round(time.time() - started, 1)})
                print(json.dumps(result, ensure_ascii=False))
                return 0
        except Exception as exc:
            result["preflight"] = {"error": f"{type(exc).__name__}: {exc}"}

    solver = None
    try:
        solver = BrowserSolver(headless=args.headless, proxy=args.proxy,
                               timezone=args.timezone, solve_timeout=args.solve_timeout)
        report = {}
        res = solver.solve(args.url, challenge_type=args.challenge_type,
                           timeout=args.timeout, cookies=cookies, report=report)
        result["report"] = report
        if res is None:
            result["error"] = "solver returned no result"
            result["elapsed_s"] = round(time.time() - started, 1)
            print(json.dumps(result))
            return 1

        result["cookies"] = [{"name": c.get("name"), "domain": c.get("domain")} for c in (res.cookies or [])]
        result["cookie_count"] = len(res.cookies or [])
        result["user_agent"] = res.user_agent
        result["browser_version"] = res.browser_version
        result["challenge_absent"] = res.challenge_absent
        resp = res.response
        if resp is not None:
            result["status"] = resp.status
            result["response_url"] = resp.url
            with open(out_path, "wb") as fh:
                fh.write(resp.body or b"")
            result["body_bytes"] = len(resp.body or b"")
            result["body_path"] = out_path
            result["ok"] = 200 <= resp.status < 300
        else:
            result["error"] = "solver returned no captured response"
        result["elapsed_s"] = round(time.time() - started, 1)
        print(json.dumps(result, ensure_ascii=False))
        return 0 if result["ok"] else 1
    except Exception as exc:
        result["error"] = f"{type(exc).__name__}: {exc}"
        result["traceback"] = traceback.format_exc(limit=3)
        result["elapsed_s"] = round(time.time() - started, 1)
        print(json.dumps(result, ensure_ascii=False))
        return 1
    finally:
        if solver is not None:
            try:
                solver.close()
            except Exception:
                pass


if __name__ == "__main__":
    sys.exit(main())
