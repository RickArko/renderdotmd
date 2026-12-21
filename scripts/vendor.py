#!/usr/bin/env python3
"""vendor.py: fetch the pinned third-party renderers into vendor/.

Usage: python3 -I scripts/vendor.py           fetch and write vendor/
       python3 -I scripts/vendor.py --check   verify vendor/ against upstream

No npm. Each tarball comes straight from registry.npmjs.org, is checked
against a pinned sha512 (the registry's own `dist.integrity`), and is read
in memory. Only the named files are written. Nothing from the archive is
executed or extracted wholesale.

Every written file's sha256 goes into vendor/SHA256SUMS, which
build-zip.sh verifies before packaging. `--check` rebuilds everything
from the pinned tarballs in memory and compares it byte for byte with
vendor/, so a hand-edited vendored file can't hide behind the -diff
attribute in .gitattributes.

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
import sys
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


def build():
    """Every vendor/ file, path -> bytes, derived from the pinned tarballs."""
    out = {}
    for pkg in PACKAGES:
        tar = fetch(pkg)
        for member, dest in pkg["files"].items():
            out[dest] = read(tar, member)
        if pkg["name"] == "katex":
            out["katex/katex.css"], out["katex/fonts.js"] = katex_assets(tar)
        print(f"fetched {pkg['name']}@{pkg['version']}")
    out["VERSIONS"] = "".join(f"{p['name']}@{p['version']}\n" for p in PACKAGES).encode()
    out["SHA256SUMS"] = "".join(
        f"{hashlib.sha256(data).hexdigest()}  {name}\n" for name, data in sorted(out.items())
    ).encode()
    return out


def write(files):
    for name, data in files.items():
        path = VENDOR / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    print(f"wrote {len(files)} files to vendor/")


def check(files):
    """Exit non-zero unless vendor/ matches upstream exactly."""
    bad = [name for name, data in sorted(files.items())
           if not (VENDOR / name).is_file() or (VENDOR / name).read_bytes() != data]
    expected = {VENDOR / name for name in files}
    extra = sorted(str(p.relative_to(VENDOR)) for p in VENDOR.rglob("*") if p.is_file() and p not in expected)
    for name in bad:
        print(f"MISMATCH vendor/{name}")
    for name in extra:
        print(f"UNEXPECTED vendor/{name}")
    if bad or extra:
        raise SystemExit("vendor/ does not match the pinned upstream packages")
    print(f"vendor/ matches upstream ({len(files)} files)")


def main(argv):
    if argv not in ([], ["--check"]):
        raise SystemExit(__doc__)
    files = build()
    if argv == ["--check"]:
        check(files)
    else:
        write(files)


if __name__ == "__main__":
    main(sys.argv[1:])
