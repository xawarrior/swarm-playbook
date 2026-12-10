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
import os
import re
import subprocess
import sys
import time
import traceback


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
    args = ap.parse_args()

    if not os.environ.get("DISPLAY") and not args.headless:
        print(json.dumps({"ok": False, "error": "no DISPLAY: run under xvfb-run (headed is required for PX)"}))
        return 2

    out_path = args.out or os.path.join(os.environ.get("TMPDIR", "/tmp"), "px-body.bin")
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
