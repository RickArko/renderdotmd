# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

`render.md` is a Manifest V3 Chromium extension (Brave/Chrome, `minimum_chrome_version` 116). It renders plain-text `.md` documents as styled pages, with KaTeX math, Mermaid diagrams and highlight.js highlighting. There is no build step and no npm: `src/` ships as written. The only third-party code lives in `vendor/`, which is pinned and hash-verified by `scripts/vendor.py` and loaded lazily. Keep the core (parser, sanitizer, UI) dependency-free. Style: 2-space indent, ES5-style `var`/IIFE modules, JSDoc on functions.

## Commands

```bash
bash scripts/test.sh               # parser golden cases + stress tests in headless Chromium (CHROME=... to override)
bash scripts/try.sh [file.md]      # throwaway-profile browser with the extension + demo (default test/kitchen-sink.md)
bash scripts/build-zip.sh          # syntax + vendor/SHA256SUMS checks, then dist/renderdotmd-<version>.zip
python3 -I scripts/vendor.py       # re-fetch vendor/ + rewrite SHA256SUMS (bump VERSION + integrity to upgrade)
python3 -I scripts/vendor.py --check  # re-derive vendor/ from the pinned tarballs; byte-compare, write nothing
```

- Tests are golden cases in `test/parser.cases.js`, as `[name, markdown, expected sanitized HTML, opts?]` (`opts` goes to `render(md, opts)`). Newlines between tags are ignored, and everything else must match exactly. To run a single case, temporarily filter `window.CASES` in `test/parser.run.js`, or open `test/parser.html` in a browser and read the failures. `test.sh` falls back to Playwright's cached Chrome for Testing (`~/.cache/ms-playwright/chromium-*`) when no system Chromium exists.
- `test.sh` runs in the page's **main world**, so it cannot catch isolated-world bugs (see below). For behavior inside the extension, load it with `--load-extension` and open `test/kitchen-sink.md`, `test/xss.md` and `test/regressions.md`. `xss.md` must leave `<html>` with no `data-pwned` attribute after you click every link. `regressions.md` covers the review fixes: math under an `## Exports` heading, prose `<script>` mentions, the remote-image placeholder and button, footnotes in link text, and Mermaid/hljs rebuilt output.
- Serving `.md` over HTTP needs `Content-Type: text/plain`. `try.sh` has the tiny server. Files with other types (such as `LICENSE`, octet-stream) download instead of displaying.
- Bump `version` in `manifest.json` for every store upload.

## Architecture

**Injection is URL-gated.** The manifest's `include_globs` (`*.md`, `*.md?*`, …) inject `markdown.js` → `enhance.js` → `content.js` plus `styles.css` only on Markdown-looking URLs. In those globs, `?` matches any one character, which is how `*.md?*` covers `.mdx`, `.mdown`, queries and fragments. `content.js` then renders only if `document.contentType` is text/plain or text/markdown (or the body is a lone `<pre>`). That check keeps GitHub's text/html blob pages, which also end in `.md`, untouched. The popup's "Render this page" injects the same files with `chrome.scripting`, keeping its `CORE_JS`/`CORE_CSS` lists in sync with the manifest.

**`src/markdown.js`** (`window.RenderMd = { render, renderFragment, sanitize }`) works in three stages:
1. Document passes: front matter, then `collectDefinitions` (it pulls `[ref]: url` and `[^note]:` bodies out, skipping fenced code), then `parseBlocks`, then footnotes.
2. `parseBlocks` is line-oriented and recursive for blockquotes and list items (depth-capped). The order of block checks matters. `interrupts()` decides what may end a paragraph, and blockquote lazy continuation and list items reuse it. When you add a block type, update both `parseBlocks` and `interrupts`.
3. `inline()` is one left-to-right tokenizer. It claims code spans, escapes, math, autolinks, raw tags and links, and stashes each result as a `\u0000N\u0001` placeholder. The remaining text is HTML-escaped, then the regex `emphasis()` pass runs, then placeholders are restored. So emphasis never sees attributes or code. Link labels and alt text recurse with `noLinks=true`, which also disables footnote refs there. Input `\u0000`/`\u0001` are replaced up front. Every tokenizer scan is bounded (`SCAN_LIMIT`). Each `emphasis()` regex body excludes its own closing delimiter run, so an unmatched opener stops at the next delimiter instead of rescanning the paragraph. A plain `[\s\S]*?` body there makes the pass quadratic; the "unclosed emphasis, 1 MB" stress case guards it.
4. Raw HTML (inline `RE_TAG` matches and HTML blocks) passes through `tagFilter()`, GFM's tagfilter plus `template`/`select`. Raw-text tags (`script`, `style`, `title`, `textarea`, `iframe`, `xmp`, `plaintext`…) are escaped to text, because an unclosed one would make `DOMParser` swallow the rest of the document. A *closed* `<script>`/`<style>` HTML block is dropped whole.

**Sanitizer: the rule that matters most.** Generated HTML is parsed with `DOMParser`, then `copyTree` **rebuilds** the allowlisted subset with fresh `createElement` nodes and copies over only validated attributes. Never insert parsed nodes into the page, even after removing attributes. In a content script's isolated world, Chromium still fires an inline `onerror` handler on a parsed node after `removeAttribute()` once the node is adopted. This was a real XSS here, and it was verified. Pages get `renderFragment()` nodes; `render()`/`sanitize()` strings exist for tests and serialize from an inert document. Policy knobs:
- `ATTRS` maps each tag to its allowed attributes.
- `DROP` removes an element together with its subtree. Keep it limited to elements whose content is never readable. Fallback containers such as noscript, iframe and form are unwrapped instead, so that an unclosed one can't swallow the rest of the document.
- `CLASS_OK` lists the only classes content may carry.
- `safeUrl()` decodes character references with `decodeRefs` first.
- Foreign (SVG/MathML) elements are unwrapped.
- Every content `id`/`name` gets the `user-content-` prefix (`contentId`), and in-page `href="#x"` becomes `#user-content-x`. An unprefixed id is a window global (DOM clobbering): `## Exports` made `typeof exports === "object"`, so KaTeX's UMD wrapper exported onto the heading and no math rendered. `content.js` (and BASB's viewer) resolve a bare `#x` in the URL to `user-content-x`.
- `opts.remoteImages === false` replaces third-party images (another http(s) origin than `opts.baseUrl`, or a `file://host/` UNC path) with a `span.renderdotmd-blocked-img` placeholder. The default (unset) loads them; `content.js` passes the user's setting.
Any new element or class the parser emits must be added to `ATTRS`/`CLASS_OK`, or it is silently stripped.

**`src/enhance.js`** (`window.RenderMdEnhance = { enhance, retheme, icon }`) post-processes the inserted tree: heading anchors, alert icons, copy buttons, KaTeX, highlight.js and Mermaid. Heavy libraries come through the caller's `load(name)`. In content scripts, `load` sends `renderdotmd:lib` to `src/background.js`, which runs `chrome.scripting.executeScript`/`insertCSS` into the **isolated world** of the requesting frame. It accepts only names in its fixed `LIBS` map. The popup's `load` appends `<script>`/`<link>` tags instead. Keep the `LIBS` maps in `background.js` and `popup.js` in sync. Mermaid source is kept in a `WeakMap` so `retheme()` can re-render diagrams when the theme flips. Library markup follows the sanitizer rule too: never `innerHTML`. highlight.js output is parsed inertly and rebuilt as `span`s by `copyTokens`, and kept only if its text equals the original. Mermaid's SVG is rebuilt by `copySvg` through `SVG_TAGS`/`LABEL_TAGS`, with no `on*`, no non-`#` hrefs, `url()`/`@import` neutralized by `cleanCss`, and reserved ids (`RESERVED_ID`) dropped. If a Mermaid upgrade emits a new element, add it to `SVG_TAGS`, or that part of the diagram silently disappears.

**CSP-proofing.** Some pages send strict CSP, such as `raw.githubusercontent.com` (`default-src 'none'`). Anything the extension adds must therefore avoid needing a fetch:
- Icons are inline SVG elements (`icon()`), never CSS `data:` URLs.
- KaTeX fonts ship as base64 in `vendor/katex/fonts.js`, which `vendor.py` generates; `vendor/katex/katex.css` has its `@font-face` rules stripped. `addKatexFonts()` registers them via `new FontFace(name, bytes)`.
- There are deliberately no `web_accessible_resources`, so sites can't fingerprint the extension.

**`src/content.js`** owns the page state:
- It detaches the original body children (`original`), so "Show source" is lossless.
- It sets `html[data-renderdotmd="light|dark"]` and `data-renderdotmd-width`. Theme `auto` is resolved in JS using `matchMedia`.
- It re-renders or rethemes when `chrome.storage.onChanged` fires.
- It answers the popup's `renderdotmd:render|source|state` messages.
- It captures `window.RenderMd`/`RenderMdEnhance` at load, before any page content exists, which avoids DOM clobbering.
- It refuses to render when the DOM already holds a render it doesn't own (`stale`). That is what an extension update or reload leaves behind: the orphaned script's source is unreachable, and rendering again would treat the rendered text as Markdown. It reports `stale` to the popup, which reloads the tab.
- `fillArticle()` renders `rawText` under the image policy and adds the filebar's one-off "Load N remote images" button.

The `DEFAULTS` object (`enabled`, `theme`, `width`, `remoteImages`) is duplicated in `content.js` and `popup.js`; change both together.

**`src/styles.css`** is scoped to `html[data-renderdotmd]`, `#renderdotmd-root` and the `renderdotmd-*` classes, so it stays inert until a render happens. Every color is a `--rmd-*` variable. The dark palette sits inside `@media screen`, so print output is always light. The highlight.js token colors are in this file; no hljs theme CSS is loaded. The popup reuses `styles.css` for its preview: `html.renderdotmd-popup` excludes the page-frame rules, and the preview element is `#renderdotmd-root.preview`.

## Constraints to preserve

- No network access at runtime: no CDNs, remote fonts or analytics, and no third-party images unless the user opts in. `PRIVACY.md` and the store listing promise this.
- Permissions are `storage`, `activeTab` and `scripting`, plus file/http(s) host access. Justify any addition in the README's permissions table and in `PRIVACY.md`.
- `build-zip.sh` ships only `manifest.json README.md LICENSE PRIVACY.md icons src vendor`. `test/`, `scripts/` and `tmp/` (gitignored scratch) are not shipped.
- `file://` pages need **Allow access to file URLs** turned on in the extension's details. Chrome 137+ ignores `--load-extension` unless it is launched with `--disable-features=DisableLoadExtensionCommandLineSwitch`; `try.sh` passes that flag.
