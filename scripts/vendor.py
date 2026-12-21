#!/usr/bin/env python3
"""vendor.py: fetch the pinned third-party renderers into vendor/.

Usage: python3 -I scripts/vendor.py

No npm. Each tarball comes straight from registry.npmjs.org, is checked
against a pinned sha512 (the registry's own `dist.integrity`), and is read
in memory. Only the named files are written. Nothing from the archive is
executed or extracted wholesale.

The extension never fetches anything at runtime. These files are committed
and loaded on demand from the extension package, and only on pages that
contain math, Mermaid or highlighted code.

To upgrade: bump VERSION, paste the new `dist.integrity` from
https://registry.npmjs.org/<pkg>/<version>, rerun this script, and test.
"""
import base64
import hashlib
import io
import json
import pathlib
import re
import tarfile
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
VENDOR = ROOT / "vendor"

PACKAGES = [
    {
        "name": "katex",
        "version": "0.19.1",
        "url": "https://registry.npmjs.org/katex/-/katex-0.19.1.tgz",
        "integrity": "sha512-jG8uKntjSEcm2EpQOh0XturpPuuC9r3Sq5HLHdsFdWZT27E672SF19QEi+of0/YeOy15lDgRhKvr5614uRrEfA==",
        "files": {
            "package/dist/katex.min.js": "katex/katex.min.js",
            "package/LICENSE": "katex/LICENSE",
        },
    },
    {
        "name": "mermaid",
        "version": "13.0.0",
        "url": "https://registry.npmjs.org/mermaid/-/mermaid-13.0.0.tgz",
        "integrity": "sha512-0Uk8PJOpT+swi1Pl+tuja0rpeBFNpC8KXNQwFqyBvggxR3ywmM6fA4JJDSJCTjFvPHSjlly7dsuedjHZR4GGIQ==",
        "files": {
            "package/dist/mermaid.min.js": "mermaid/mermaid.min.js",
            "package/LICENSE": "mermaid/LICENSE",
        },
    },
    {
        "name": "@highlightjs/cdn-assets",
        "version": "11.13.0",
        "url": "https://registry.npmjs.org/@highlightjs/cdn-assets/-/cdn-assets-11.13.0.tgz",
        "integrity": "sha512-MLjGCvvXhQmBPuCFA0UWl7FGwL8mAsHASG6XJ2PdEq2ZGy/bVwEZRejnUIWzvfbtxUFR0ULNYU0jaw6pHjYJPg==",
        "files": {
            "package/highlight.min.js": "hljs/highlight.min.js",
            "package/LICENSE": "hljs/LICENSE",
        },
    },
]


def fetch(pkg):
    """Download a tarball and verify it against the pinned sha512."""
    with urllib.request.urlopen(pkg["url"], timeout=60) as r:
        data = r.read()
    algo, expected = pkg["integrity"].split("-", 1)
    actual = base64.b64encode(hashlib.new(algo, data).digest()).decode()
    if actual != expected:
        raise SystemExit(f"integrity mismatch for {pkg['name']}@{pkg['version']}")
    return tarfile.open(fileobj=io.BytesIO(data), mode="r:gz")


def read(tar, member):
    f = tar.extractfile(member)
    if f is None:
        raise SystemExit(f"missing {member}")
    return f.read()


def katex_assets(tar):
    """Split KaTeX's CSS from its fonts.

    Returns (css, js). The css is katex.min.css with every @font-face rule
    removed. The js defines self.__renderdotmdKatexFonts: a list of
    [family, weight, style, base64 woff2] entries. enhance.js registers
    these through the FontFace API from in-memory bytes. That path needs
    no web_accessible_resources entry (which would let sites probe for
    the extension), and no page CSP can block it. A data: URL in CSS would
    be blocked by font-src, e.g. on raw.githubusercontent.com.
    """
    css = read(tar, "package/dist/katex.min.css").decode()
    faces = re.findall(r"@font-face\{[^}]*\}", css)
    fonts = []
    for face in faces:
        family = re.search(r"font-family:\"?([\w-]+)", face).group(1)
        weight = re.search(r"font-weight:(\d+)", face).group(1)
        style = re.search(r"font-style:(\w+)", face).group(1)
        file = re.search(r"url\(fonts/([\w-]+)\.woff2\)", face).group(1)
        b64 = base64.b64encode(read(tar, f"package/dist/fonts/{file}.woff2")).decode()
        fonts.append([family, weight, style, b64])
    if len(fonts) < 15:
        raise SystemExit(f"unexpected katex.min.css shape ({len(fonts)} font faces)")
    for face in faces:
        css = css.replace(face, "")
    js = "self.__renderdotmdKatexFonts = " + json.dumps(fonts, separators=(",", ":")) + ";\n"
    return css.encode(), js.encode()


def main():
    for pkg in PACKAGES:
        tar = fetch(pkg)
        for member, dest in pkg["files"].items():
            path = VENDOR / dest
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(read(tar, member))
        if pkg["name"] == "katex":
            css, js = katex_assets(tar)
            (VENDOR / "katex/katex.css").write_bytes(css)
            (VENDOR / "katex/fonts.js").write_bytes(js)
        print(f"vendored {pkg['name']}@{pkg['version']}")
    (VENDOR / "VERSIONS").write_text("".join(f"{p['name']}@{p['version']}\n" for p in PACKAGES))


if __name__ == "__main__":
    main()
