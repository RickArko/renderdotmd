#!/usr/bin/env bash
# build-zip.sh — produce the Chrome Web Store upload zip reproducibly.
# Usage: bash scripts/build-zip.sh
# Output: dist/renderdotmd-<version>.zip (contains manifest.json at root)
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")
mkdir -p dist

# Pre-flight: manifest parses, scripts syntax-check, icons present.
python3 -c "import json; json.load(open('manifest.json')); print('manifest OK')"
for f in src/*.js; do node --check "$f"; done
for f in vendor/katex/katex.min.js vendor/katex/katex.css vendor/katex/fonts.js \
         vendor/hljs/highlight.min.js vendor/mermaid/mermaid.min.js; do
  test -f "$f" || { echo "missing $f (run: python3 -I scripts/vendor.py)"; exit 1; }
done
# Vendored code must match the checksums vendor.py recorded (vendor/** is
# -diff in git, so review can't be relied on to spot an edited file).
if command -v sha256sum >/dev/null 2>&1; then SHA="sha256sum"; else SHA="shasum -a 256"; fi
(cd vendor && $SHA --check --quiet SHA256SUMS) || { echo "vendor/ checksum mismatch (verify: python3 -I scripts/vendor.py --check)"; exit 1; }
for s in 16 32 48 128; do
  test -f "icons/icon${s}.png" || { echo "missing icons/icon${s}.png"; exit 1; }
done

ZIP="dist/renderdotmd-${VERSION}.zip"
rm -f "$ZIP"
zip -r -X "$ZIP" manifest.json README.md LICENSE PRIVACY.md icons src vendor \
  -x '*/.DS_Store' >/dev/null
unzip -l "$ZIP" | tail -1   # summary line (head would SIGPIPE under pipefail)
echo "built $ZIP"
