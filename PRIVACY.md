# Privacy Policy for render.md

**Effective date:** 2026-10-03

render.md renders Markdown documents locally in your browser.

- **No data collection.** The extension collects, transmits, and sells no data
  of any kind. There are no analytics, trackers, remote fonts, or CDNs.
- **Local processing only.** Markdown text is read from the page you already
  have open and converted to HTML on your device. Nothing leaves your machine.
  Math (KaTeX), diagrams (Mermaid) and code highlighting (highlight.js) are
  bundled inside the extension and loaded from it, never from the network.
- **No remote images unless you allow them.** A document can reference
  images on other websites, and loading one would tell that site your IP
  address and when you opened the file. render.md does not load them: each
  shows as a placeholder with its description. You can load them for one
  page (the **Load remote images** button) or always (a popup setting).
  Images from the same site as the document, and local images, load
  normally.
- **Stored settings only.** Theme, width, remote-image, and enabled preferences are saved
  with `chrome.storage.sync`, which syncs through your own browser profile
  (Google/Brave sync) if you have it enabled. These settings contain no
  personal information.
- **Permissions used:**
  - `storage` — persist your display preferences.
  - `activeTab` — let the toolbar popup render (or un-render) the current tab.
  - `scripting` — load the bundled math/diagram/highlighting code into a
    Markdown tab only when that document needs it.
  - Host access to `file://`, `http://`, `https://` — read the raw Markdown
    text of pages you visit so it can be displayed. Page content is never
    copied, uploaded, or shared.
- **Contact:** file an issue on the project repository to reach the maintainer.

When publishing to the Chrome Web Store, host this file at a public URL and
paste that URL into the store listing's privacy-policy field.
