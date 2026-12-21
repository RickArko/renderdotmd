#!/usr/bin/env bash
# test.sh — run the parser test suite in headless Chromium. No npm.
#
# Usage: bash scripts/test.sh            (auto-detects a Chromium binary)
#        CHROME=/path/to/chrome bash scripts/test.sh
#
# Also runnable by hand: open test/parser.html in any Chromium browser.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

find_chrome() {
  if [ -n "${CHROME:-}" ]; then printf '%s' "$CHROME"; return 0; fi
  for c in chromium chromium-browser google-chrome google-chrome-stable brave-browser brave; do
    command -v "$c" >/dev/null 2>&1 && { printf '%s' "$c"; return 0; }
  done
  for c in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
           "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"; do
    test -x "$c" && { printf '%s' "$c"; return 0; }
  done
  # Playwright's cached Chrome for Testing, if present.
  c="$(ls -d "$HOME"/.cache/ms-playwright/chromium-*/chrome-linux*/chrome 2>/dev/null | sort -V | tail -1 || true)"
  test -n "$c" && test -x "$c" && { printf '%s' "$c"; return 0; }
  return 1
}
CHROME_BIN="$(find_chrome)" || { echo "error: no Chromium binary found (set CHROME=...)"; exit 1; }

PROFILE="$(mktemp -d "${TMPDIR:-/tmp}/renderdotmd-test.XXXXXX")"
trap 'rm -rf "$PROFILE"' EXIT

OUT="$("$CHROME_BIN" --headless=new --disable-gpu --no-first-run --user-data-dir="$PROFILE" \
  --allow-file-access-from-files --virtual-time-budget=20000 \
  --dump-dom "file://$ROOT/test/parser.html" 2>/dev/null)"

# Print failures as plain text.
printf '%s\n' "$OUT" | python3 -c '
import html, re, sys
dom = sys.stdin.read()
for block in re.findall(r"<pre class=\"fail\">(.*?)</pre>", dom, re.S):
    print(html.unescape(block)); print()
m = re.search(r"RESULT: [A-Z]+[^<]*", dom)
print(m.group(0) if m else "RESULT: NO OUTPUT")
sys.exit(0 if m and m.group(0).startswith("RESULT: PASS") else 1)
'
