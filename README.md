# `renderdotmd` — clean Markdown viewer for Chromium Browsers

Renders `.md` / `.markdown` / `.mdown` / `.mkd` / `.mdx` files as clean,
readable pages, with **LaTeX math**, **Mermaid diagrams** and **syntax
highlighting**. There's no build step, no npm and no network calls. Load it
unpacked and it works offline.

![license](https://img.shields.io/badge/license-MIT-green) ![mv3](https://img.shields.io/badge/manifest-V3-blue)

## Install

**Happy path: one command.**

```bash
bash scripts/try.sh                  # opens test/kitchen-sink.md
bash scripts/try.sh README.md        # or any .md inside the repo
```

This opens Brave (or Chrome/Chromium) in a throwaway profile with the
extension loaded and the demo rendered. Your real profile is untouched, and
closing the window deletes the throwaway one. On WSL with no Linux browser
installed, it launches your Windows Brave. (A persistent one-click install
needs the Web Store listing, per [STORE_LISTING.md](STORE_LISTING.md):
Chrome and Brave allow no other non-developer install path.)

**Permanent install (your everyday Brave):**

1. Open `brave://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and select this folder (the one containing
   `manifest.json`). On WSL, that is
   `\\wsl.localhost\<distro>\home\<you>\…\renderdotmd`.
3. Pin **render.md** to the toolbar for one-click Render / Show source.
4. For local files: on `brave://extensions`, click **Details** on render.md
   and turn on **Allow access to file URLs**. Then open any `file:///…/*.md`.
5. After pulling changes, click ↻ on the extension card and reload the tab.

## What it does

- **Auto-renders** Markdown documents that the browser shows as plain text:
  local `file://` files and `http(s)` URLs ending in a Markdown extension,
  including `raw.githubusercontent.com`. HTML pages that merely end in `.md`
  (GitHub's blob view) are left alone.
- **Markdown**: CommonMark plus GitHub extensions. That covers ATX and
  setext headings, nested and loose lists, task lists, tables with
  alignment, fenced/indented code, reference links, autolinks (including
  bare URLs), footnotes, `> [!NOTE]` alerts, front matter (collapsed),
  `<details>`, `:emoji:` shortcodes, hard breaks and backslash escapes.
- **Math**: `$…$`, `$$…$$`, `\(…\)`, `\[…\]` and ` ```math `, via KaTeX.
- **Diagrams**: ` ```mermaid ` blocks via Mermaid. They follow the theme.
- **Code**: highlighting for about 35 common languages (highlight.js),
  plus a copy button.
- **Reading UX**: light/dark/system themes, narrow/wide width, heading
  anchor links, deep links (`#section`) that land correctly after
  rendering, and print-friendly output.
- **Remote images are off by default**: an image hosted on another site
  shows as a placeholder until you click **Load remote images** (this page)
  or turn on the popup setting (always). Local and same-site images load
  normally. A Markdown file can't be used as a tracking pixel.
- **Popup**: auto-render on/off, theme, width, remote images, **Render this page** (force
  any page's text through the renderer), **Show source**, and a
  paste-to-preview box (math and diagrams included).

## Security model

- The page can't see or call the parser. It runs in the extension's
  isolated world.
- Parser output is parsed inertly (`DOMParser`), and then the allowlisted
  subset is **rebuilt as fresh nodes**. No parsed node and no
  HTML string ever reaches the page. This is deliberate. In a content
  script's isolated world, Chromium still fires an inline handler
  (`onerror=…`) on a parsed node after `removeAttribute()`. So the usual
  "sanitize in place, then insert" approach is not safe in an extension.
- An allowlist covers tags, attributes and classes. URLs are restricted to
  http(s)/mailto/file/relative, plus raster `data:` images. Character
  references are decoded first, so `&#106;avascript:` doesn't slip through.
- Raw HTML gets GitHub's tagfilter: `<script>`, `<style>`, `<title>`,
  `<iframe>`, `<textarea>` and other raw-text tags show as text, so a prose
  mention ("put it in a `<script>` tag") can't swallow the rest of the page.
- Content ids and names get GitHub's `user-content-` prefix (links to
  `#section` still work). An unprefixed `id="exports"` would otherwise
  clobber the `exports` global the vendored bundles test for.
- KaTeX runs with `trust: false`. Mermaid runs with `securityLevel: "strict"`,
  and its SVG, like highlight.js's markup, is rebuilt through an allowlist
  of fresh nodes rather than assigned to `innerHTML`: no event handlers,
  external links or `url()` fetches survive.
- `vendor/SHA256SUMS` records every vendored file. `build-zip.sh` refuses
  to package on a mismatch, and `vendor.py --check` re-derives `vendor/`
  from the pinned upstream tarballs and compares it byte for byte.
- [test/xss.md](test/xss.md) is the attack fixture. It contains more than
  40 payloads, and the end-to-end check asserts that none of them fire.

## Performance

- Content scripts are injected **only on Markdown-looking URLs**, using
  `include_globs`. Every other page you visit pays nothing.
- The renderers (KaTeX ~620 KB, highlight.js ~135 KB, Mermaid ~2.6 MB) are
  loaded **on demand**, only when the document contains math, highlighted
  code or a diagram. The service worker injects them, and it sleeps
  otherwise.
- Highlighting yields to the event loop every ~12 ms on large documents.
  The parser is linear-time on pathological input; the stress cases are in
  `test/parser.run.js`.

## Project layout

```text
renderdotmd/
├── manifest.json        # MV3: storage/activeTab/scripting + service worker
├── src/
│   ├── markdown.js      # dependency-free parser + rebuild sanitizer (RenderMd)
│   ├── enhance.js       # anchors, copy buttons, KaTeX/hljs/Mermaid upgrades
│   ├── content.js       # detection, render/swap, settings, popup messaging
│   ├── background.js    # service worker: injects vendored libs on request
│   ├── styles.css       # reading styles, light/dark via CSS variables
│   └── popup.{html,js,css}
├── vendor/              # pinned KaTeX / Mermaid / highlight.js (+ LICENSEs)
├── scripts/
│   ├── try.sh           # throwaway-profile demo (Linux/macOS/WSL)
│   ├── test.sh          # parser tests in headless Chromium
│   ├── vendor.py        # re-fetch vendor/ (pinned versions + sha512)
│   └── build-zip.sh     # Web Store upload zip
└── test/
    ├── kitchen-sink.md  # every feature, one document (the demo)
    ├── xss.md           # attack fixture
    └── parser.*         # golden-case test runner (no npm)
```

## Permissions (why each one)

| Permission               | Why                                                        |
| ------------------------ | ---------------------------------------------------------- |
| `storage`                | Persist theme/width/remote-images/enabled via `chrome.storage.sync` |
| `activeTab`              | Popup's Render / Show source acts on the open tab          |
| `scripting`              | Load the bundled renderers into a tab only when it needs them |
| `file://, http(s)` hosts | Read the raw Markdown text from the page itself; nothing leaves the machine |

There are no `web_accessible_resources`, so sites can't detect the
extension. KaTeX's fonts are registered from in-memory bytes through the
`FontFace` API, which also works under strict page CSPs.

## Development

No toolchain. Edit the files, then reload with ↻ at `brave://extensions`.

```bash
bash scripts/test.sh                 # parser golden cases + stress, headless Chromium
python3 -I scripts/vendor.py         # re-fetch vendor/ (verifies pinned sha512)
python3 -I scripts/vendor.py --check # prove vendor/ matches upstream byte for byte
bash scripts/build-zip.sh            # syntax + vendor checksum checks, then the zip
```

`test/parser.html` also runs in any browser if you open it directly.

## Privacy

Renders locally. No analytics, no remote fonts, no CDNs, no cookies, and no
remote images unless you allow them. Settings
sync through your own Chrome/Brave profile sync only. See [PRIVACY.md](PRIVACY.md).

## Contributing

Issues and PRs welcome. The core (parser, sanitizer, UI) stays
dependency-free. Third-party code lives only in `vendor/`, pinned by hash
and loaded lazily. Match the existing style: 2-space indent, ES5-style
`var`/IIFE modules, and JSDoc on functions.

## License

MIT — see [LICENSE](LICENSE). Replace `YOUR NAME` with the publisher before
listing on the Chrome Web Store. Vendored libraries keep their own licenses
(`vendor/*/LICENSE`: KaTeX MIT, Mermaid MIT, highlight.js BSD-3-Clause).
