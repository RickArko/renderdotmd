#!/usr/bin/env bash
# try.sh — one-command trial of render.md.
#
# Launches Brave (or Chrome/Chromium) with an isolated throwaway profile,
# loads this extension, and opens the kitchen-sink demo served over
# loopback (so no file-access toggle is needed). Your real profile is
# untouched; closing the window deletes the throwaway one.
#
# Usage: bash scripts/try.sh [path/inside/repo.md]     default: test/kitchen-sink.md
#        BROWSER=/path/to/browser bash scripts/try.sh
#
# WSL: if no Linux browser is installed, the Windows Brave/Chrome is used;
# it loads the extension from \\wsl.localhost\… and reaches the demo
# server through WSL's localhost forwarding.
#
# For a permanent install: brave://extensions → Developer mode → Load
# unpacked → this folder (see README).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DOC="${1:-test/kitchen-sink.md}"
test -f "$ROOT/$DOC" || { echo "error: $DOC not found (path is relative to the repo root)"; exit 1; }

IS_WSL=0
grep -qi microsoft /proc/version 2>/dev/null && IS_WSL=1

find_browser() {
  if [ -n "${BROWSER:-}" ]; then printf '%s' "$BROWSER"; return 0; fi
  case "$(uname -s)" in
    Darwin)
      for c in "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" \
               "$HOME/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" \
               "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; do
        test -x "$c" && { printf '%s' "$c"; return 0; }
      done ;;
    Linux)
      for c in brave-browser brave brave-browser-stable google-chrome chromium chromium-browser; do
        command -v "$c" >/dev/null 2>&1 && { printf '%s' "$(command -v "$c")"; return 0; }
      done
      if [ "$IS_WSL" = 1 ]; then
        for c in /mnt/c/Users/*/AppData/Local/BraveSoftware/Brave-Browser/Application/brave.exe \
                 "/mnt/c/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe" \
                 "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe"; do
          test -f "$c" && { printf '%s' "$c"; return 0; }
        done
      fi ;;
  esac
  return 1
}
BRAVE="$(find_browser)" || { echo "error: no Brave/Chrome/Chromium found (set BROWSER=...)"; exit 1; }

PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')"

# Serve .md as text/plain so the browser displays (not downloads) it.
python3 -I -c "
import os, sys
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
os.chdir(sys.argv[1])
class H(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      '.md': 'text/plain; charset=utf-8'}
    def log_message(self, *a):
        pass
ThreadingHTTPServer(('127.0.0.1', int(sys.argv[2])), H).serve_forever()
" "$ROOT" "$PORT" &
SERVER=$!

EXT_ARG="$ROOT"
if [[ "$BRAVE" == *.exe ]]; then
  # Windows browser: Windows paths for the profile and the extension.
  WIN_TEMP="$(cmd.exe /c 'echo %TEMP%' 2>/dev/null | tr -d '\r')"
  PROFILE="$(wslpath -u "$WIN_TEMP")/renderdotmd-profile.$$"
  mkdir -p "$PROFILE"
  PROFILE_ARG="$(wslpath -w "$PROFILE")"
  EXT_ARG="$(wslpath -w "$ROOT")"
else
  PROFILE="$(mktemp -d "${TMPDIR:-/tmp}/renderdotmd-profile.XXXXXX")"
  PROFILE_ARG="$PROFILE"
fi

cleanup() {
  kill "$SERVER" 2>/dev/null || true
  rm -rf "$PROFILE"
}
trap cleanup EXIT

URL="http://127.0.0.1:$PORT/$DOC"
echo "browser: $BRAVE"
echo "demo:    $URL (throwaway profile, removed when the window closes)"
# Chrome 137+ ignores --load-extension unless this feature is disabled.
"$BRAVE" --user-data-dir="$PROFILE_ARG" --no-first-run --no-default-browser-check \
  --disable-features=DisableLoadExtensionCommandLineSwitch \
  --load-extension="$EXT_ARG" "$URL" >/dev/null 2>&1
