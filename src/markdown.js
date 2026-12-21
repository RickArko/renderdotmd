/**
 * markdown.js — self-contained Markdown → sanitized HTML renderer.
 *
 * Zero dependencies: no CDN, no build step, no supply-chain risk. Covers
 * CommonMark's everyday surface plus the GitHub extensions people expect:
 *
 *   blocks: ATX + setext headings, fenced (``` / ~~~) and indented code,
 *           blockquotes, GitHub alerts (> [!NOTE]), nested ordered/bullet/
 *           task lists (tight + loose), GFM tables, hr, raw HTML blocks,
 *           $$ / \[ display math, ```math, YAML/TOML front matter,
 *           footnotes, reference-link definitions.
 *   inline: code spans (any backtick run), backslash escapes, links and
 *           images (inline + reference + collapsed + shortcut), autolinks
 *           (<…> and bare URLs), raw inline HTML, $…$ / \(…\) math,
 *           bold, italic, bold-italic, ~~strike~~, hard breaks, a small
 *           set of :emoji: shortcodes.
 *
 * Math and Mermaid are emitted as inert markers (.math-inline,
 * .math-display, code.language-mermaid) that enhance.js renders later.
 *
 * Security model: the generated HTML is parsed inertly (DOMParser), and
 * the allowlisted subset is REBUILT as fresh nodes: new elements carrying
 * only the validated attributes. Pages receive those nodes
 * (renderFragment), never parsed nodes and never a string to re-parse.
 * This avoids mXSS, and also a Chromium isolated-world quirk where
 * stripped inline handlers on parsed nodes still fire (see copyTree).
 *
 * Content ids and names get GitHub's "user-content-" prefix, and in-page
 * #fragment links are rewritten to match. Otherwise an id such as
 * "exports" or "define" would clobber the window global of that name, which
 * the vendored UMD bundles test for (DOM clobbering).
 *
 * Exposes one global: window.RenderMd = { render, renderFragment, sanitize }.
 * render / renderFragment take an optional `opts`:
 *   remoteImages  false → images on another origin are not loaded; each
 *                 becomes a .renderdotmd-blocked-img placeholder.
 *   baseUrl       URL that decides "another origin" (default: the
 *                 target document's base URL).
 */
(function () {
  "use strict";

  if (window.RenderMd && typeof window.RenderMd.renderFragment === "function") return;

  var XHTML_NS = "http://www.w3.org/1999/xhtml";
  var MAX_DEPTH = 48; // container nesting (blockquote/list) before flattening
  var SCAN_LIMIT = 4000; // max chars an inline construct may span

  // ---------------------------------------------------------------------
  // Text helpers
  // ---------------------------------------------------------------------

  /** Escape the five HTML-significant chars. */
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  var ENTITIES = { lt: "<", gt: ">", quot: '"', "#39": "'", amp: "&" };

  /** Plain text of an HTML fragment we produced (only our own entities). */
  function htmlToText(html) {
    return html.replace(/<[^>]*>/g, "").replace(/&(lt|gt|quot|#39|amp);/g, function (_, e) {
      return ENTITIES[e];
    });
  }

  var NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", colon: ":", tab: "\t", newline: "\n", sol: "/", lpar: "(", rpar: ")", period: "." };

  /**
   * Decode character references in link destinations/titles (CommonMark),
   * so `&#106;avascript:` is judged as `javascript:` by safeUrl.
   */
  function decodeRefs(s) {
    if (s.indexOf("&") === -1) return s;
    return s.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));/g, function (m, dec, hex, name) {
      if (name) {
        var v = NAMED[name.toLowerCase()];
        return v === undefined ? m : v;
      }
      var cp = dec ? parseInt(dec, 10) : parseInt(hex, 16);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : "\ufffd";
    });
  }

  /** Remove Markdown backslash escapes (`\*` → `*`). */
  function unescapeMd(s) {
    return s.replace(/\\([!-\/:-@\[-`{-~])/g, "$1");
  }

  /** Case- and whitespace-insensitive key for reference labels. */
  function normalizeLabel(s) {
    return s.trim().replace(/\s+/g, " ").toLowerCase();
  }

  /** Expand tabs in leading indentation to 4-column stops. */
  function expandLeadingTabs(line) {
    if (line.indexOf("\t") === -1) return line;
    return line.replace(/^[ \t]+/, function (ws) {
      var out = "";
      for (var i = 0; i < ws.length; i++) {
        if (ws[i] === "\t") out += "    ".slice(out.length % 4);
        else out += " ";
      }
      return out;
    });
  }

  var EMOJI = {
    "+1": "👍", "-1": "👎", thumbsup: "👍", thumbsdown: "👎", tada: "🎉",
    rocket: "🚀", sparkles: "✨", fire: "🔥", bug: "🐛", warning: "⚠️",
    x: "❌", white_check_mark: "✅", heavy_check_mark: "✔️", check: "✔️",
    bulb: "💡", memo: "📝", book: "📖", books: "📚", link: "🔗", lock: "🔒",
    key: "🔑", package: "📦", wrench: "🔧", hammer: "🔨", gear: "⚙️",
    art: "🎨", zap: "⚡", boom: "💥", star: "⭐", heart: "❤️", eyes: "👀",
    smile: "😄", wink: "😉", thinking: "🤔", construction: "🚧",
    rotating_light: "🚨", information_source: "ℹ️", exclamation: "❗",
    question: "❓", point_right: "👉", pushpin: "📌", clipboard: "📋",
    calendar: "📅", computer: "💻", chart_with_upwards_trend: "📈",
    hourglass: "⌛", stop_sign: "🛑", no_entry: "⛔", recycle: "♻️",
    lipstick: "💄", truck: "🚚", pencil2: "✏️", white_circle: "⚪",
    red_circle: "🔴", green_circle: "🟢", yellow_circle: "🟡", "100": "💯",
  };

  function emoji(escapedText) {
    if (escapedText.indexOf(":") === -1) return escapedText;
    return escapedText.replace(/:([a-z0-9_+-]{1,40}):/g, function (m, k) {
      return Object.prototype.hasOwnProperty.call(EMOJI, k) ? EMOJI[k] : m;
    });
  }

  // ---------------------------------------------------------------------
  // URL policy + sanitizer
  // ---------------------------------------------------------------------

  /**
   * Allow http(s)/mailto/file, relative URLs and fragments; images may
   * also be raster data: URIs. Everything else (javascript:, vbscript:,
   * data:text/html, …) returns null. Control chars and whitespace are
   * stripped before reading the scheme, as browsers do.
   */
  function safeUrl(url, isImage) {
    if (url == null) return null;
    var u = String(url).trim();
    var probe = u.replace(/[\u0000-\u0020\u007f-\u009f]/g, "");
    var m = /^([a-z][a-z0-9+.-]*):/i.exec(probe);
    if (!m) return u; // relative path, ?query, #fragment, //host
    var scheme = m[1].toLowerCase();
    if (scheme === "http" || scheme === "https" || scheme === "mailto" || scheme === "file") return u;
    if (isImage && /^data:image\/(?:png|gif|jpe?g|webp|avif|bmp);base64,[a-z0-9+\/=]+$/i.test(probe)) {
      return u;
    }
    return null;
  }

  var CELL = ["align", "colspan", "rowspan"];
  var HEADING = ["id", "align"];
  /** Tag → permitted attributes. Anything else is unwrapped to its text. */
  var ATTRS = {
    a: ["href", "title", "id", "name", "class"],
    abbr: ["title"], b: [], blockquote: [], br: [], caption: [],
    code: ["class"], dd: [], del: [], details: ["open", "class"],
    div: ["class", "align"], dl: [], dt: [], em: [], figcaption: [],
    figure: [], h1: HEADING, h2: HEADING, h3: HEADING, h4: HEADING,
    h5: HEADING, h6: HEADING, hr: [], i: [],
    img: ["src", "alt", "title", "width", "height", "align"],
    input: ["type", "checked", "disabled"], ins: [], kbd: [],
    li: ["id", "class"], mark: [], ol: ["start", "class"],
    p: ["align", "class"], pre: [], q: [], s: [], samp: [],
    section: ["class"], small: [], span: ["class"], strong: [], sub: [],
    summary: [], sup: ["class"], table: [], tbody: [], td: CELL,
    tfoot: [], th: CELL, thead: [], tr: [], tt: [], u: [],
    ul: ["class"], var: [], wbr: [],
  };

  /**
   * Removed together with their contents: only elements whose content is
   * never readable text. Fallback containers (noscript, iframe, object,
   * video, form, textarea…) are unwrapped like any unknown tag instead, so
   * an unclosed one can't swallow the rest of the document.
   */
  var DROP = {
    script: 1, style: 1, template: 1, title: 1, head: 1, meta: 1, link: 1,
    base: 1, embed: 1, frame: 1, frameset: 1,
  };

  /** Only our own semantic classes survive; user CSS hooks do not. */
  var CLASS_OK = new RegExp(
    "^(?:language-[\\w+#.-]{1,40}|math|math-inline|math-display|" +
      "markdown-alert|markdown-alert-(?:note|tip|important|warning|caution)|" +
      "markdown-alert-title|footnotes|footnote-ref|footnote-backref|" +
      "task-list-item|contains-task-list|frontmatter)$"
  );

  var hasOwn = Object.prototype.hasOwnProperty;
  var ID_PREFIX = "user-content-";

  /** Namespace a content id/name so it can't clobber globals or our hooks. */
  function contentId(v) {
    return v.indexOf(ID_PREFIX) === 0 ? v : ID_PREFIX + v;
  }

  /** Copy the attributes of `src` that survive the policy onto `el`. */
  function copyAttributes(src, el, tag) {
    var allowed = ATTRS[tag];
    for (var i = 0; i < src.attributes.length; i++) {
      var attr = src.attributes[i];
      var name = attr.name.toLowerCase();
      var v = attr.value;
      if (allowed.indexOf(name) === -1) continue;
      if (name === "href" || name === "src") {
        v = safeUrl(v, tag === "img");
        if (v === null) continue;
        if (name === "href" && v.length > 1 && v[0] === "#") v = "#" + contentId(v.slice(1));
      } else if (name === "class") {
        v = v.split(/\s+/).filter(function (c) {
          return CLASS_OK.test(c);
        }).join(" ");
        if (!v) continue;
      } else if (name === "id" || name === "name") {
        if (!v) continue;
        v = contentId(v);
      }
      el.setAttribute(name, v);
    }
    if (tag === "input") el.setAttribute("disabled", "");
    if (tag === "img") {
      el.setAttribute("loading", "lazy");
      el.setAttribute("decoding", "async");
    }
  }

  /**
   * Rebuild the allowlisted subset of `src`'s children under `dst` with
   * fresh nodes from `doc`. Parsed nodes are never inserted anywhere.
   * In a content script's isolated world, an inline handler (onerror=…)
   * that was parsed into ANY container (createHTMLDocument, DOMParser,
   * <template>) still fires after removeAttribute() once the node is
   * adopted into the page. Cleaning in place is therefore not enough,
   * and copying is. The HTML parser caps depth at 512, which bounds the
   * recursion.
   */
  /**
   * Would this image fetch from a third party? An http(s) URL on another
   * origin, or a file: URL with a host: on Windows that is a UNC share,
   * which leaks credentials over SMB.
   */
  function isRemoteImage(src, base) {
    var u = safeUrl(src, true);
    if (!u) return false;
    var url;
    try {
      url = new URL(u, base);
    } catch (e) {
      return false;
    }
    if (url.protocol === "file:") return url.host !== "";
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    try {
      return url.origin !== new URL(base).origin;
    } catch (e) {
      return true;
    }
  }

  /** Stand-in for a remote image that was not loaded. */
  function blockedImage(node, doc) {
    var span = doc.createElement("span");
    span.className = "renderdotmd-blocked-img";
    span.title = "Remote image not loaded: " + node.getAttribute("src");
    span.textContent = (node.getAttribute("alt") || "").trim() || "image";
    return span;
  }

  function copyTree(src, dst, doc, opts) {
    for (var node = src.firstChild; node; node = node.nextSibling) {
      if (node.nodeType === 3) {
        dst.appendChild(doc.createTextNode(node.data));
        continue;
      }
      if (node.nodeType !== 1) continue; // comments, processing instructions
      var tag = node.localName;
      if (node.namespaceURI !== XHTML_NS) {
        // SVG/MathML wrappers: keep the text, drop their script/style. An
        // unclosed <math> must not swallow the rest of the document.
        if (tag !== "script" && tag !== "style") copyTree(node, dst, doc, opts);
        continue;
      }
      if (DROP[tag] === 1) continue;
      if (!hasOwn.call(ATTRS, tag)) {
        copyTree(node, dst, doc, opts); // unknown tag: keep its contents
        continue;
      }
      if (tag === "input" && String(node.getAttribute("type")).toLowerCase() !== "checkbox") continue;
      if (tag === "img" && opts.remoteImages === false && isRemoteImage(node.getAttribute("src"), opts.baseUrl)) {
        dst.appendChild(blockedImage(node, doc));
        continue;
      }
      var el = doc.createElement(tag);
      copyAttributes(node, el, tag);
      copyTree(node, el, doc, opts);
      dst.appendChild(el);
    }
  }

  /**
   * Parse untrusted `html` without executing or fetching anything (a
   * DOMParser document has no browsing context and scripting disabled),
   * then return a sanitized copy as a fragment owned by `doc`.
   */
  function sanitizeToFragment(html, doc, opts) {
    opts = opts || {};
    var policy = {
      remoteImages: opts.remoteImages !== false,
      baseUrl: String(opts.baseUrl || doc.baseURI || location.href),
    };
    var parsed = new DOMParser().parseFromString(html, "text/html");
    var frag = doc.createDocumentFragment();
    copyTree(parsed.body, frag, doc, policy);
    return frag;
  }

  /** Sanitized HTML string, built in an inert document (no image loads). */
  function sanitizeToString(html, opts) {
    var inert = document.implementation.createHTMLDocument("");
    inert.body.appendChild(sanitizeToFragment(html, inert, opts));
    return inert.body.innerHTML;
  }

  // ---------------------------------------------------------------------
  // Inline parser
  // ---------------------------------------------------------------------

  var PUNCT = /[!-\/:-@\[-`{-~]/;
  var RE_TAG = /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/y;
  var RE_COMMENT = /<!--[\s\S]*?-->/y;
  var RE_AUTOLINK = /<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*)>/y;
  var RE_EMAIL = /<([A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*)>/y;
  var RE_BARE_URL = /(?:https?:\/\/|www\.)[^\s<]+/iy;

  /**
   * GFM's tagfilter, plus <template> and <select>. The parser reads these
   * as raw text (script, style, title, textarea, xmp, iframe, noembed,
   * noframes, plaintext) or as a container that swallows markup (template,
   * select) until a matching end tag. One left unclosed in raw HTML, as in
   * "put it in a <script> tag", would eat the rest of the document. Their
   * `<` is escaped, so the tag shows as text instead.
   */
  var RE_FILTERED_TAG =
    /<(\/?)(script|style|title|textarea|xmp|iframe|noembed|noframes|plaintext|template|select)(?=[\s\/>]|$)/gi;

  function tagFilter(html) {
    return html.replace(RE_FILTERED_TAG, "&lt;$1$2");
  }

  function mathSpan(tex, display) {
    return (
      '<span class="math ' + (display ? "math-display" : "math-inline") + '">' +
      escapeHtml(tex) +
      "</span>"
    );
  }

  /**
   * Emphasis over the tokenizer's output. Every tag and code span is
   * already a \u0000N\u0001 placeholder, so these patterns only ever see
   * escaped text — never attribute values or code.
   *
   * Each span's body may not contain its own closing delimiter run, so a
   * lazy scan stops at the next one instead of running to the end of the
   * paragraph. That keeps the pass linear: with `[\s\S]*?`, every
   * unmatched opener rescanned the rest of the text (quadratic on input
   * like "*a *a *a …").
   */
  function emphasis(s) {
    return s
      .replace(/(^|[^*])\*\*\*(?![\s*])((?:[^*]|\*(?!\*\*))*?[^\s*])\*\*\*(?!\*)/g, "$1<em><strong>$2</strong></em>")
      .replace(/(^|[^*])\*\*(?!\s)((?:[^*]|\*(?!\*))*?\S)\*\*(?!\*)/g, "$1<strong>$2</strong>")
      .replace(/(^|[^\p{L}\p{N}_])__(?!\s)((?:[^_]|_(?!_))*?\S)__(?![\p{L}\p{N}_])/gu, "$1<strong>$2</strong>")
      .replace(/(^|[^*])\*(?![\s*])([^*]*?[^\s*])\*(?!\*)/g, "$1<em>$2</em>")
      .replace(
        /(^|[^\p{L}\p{N}_])_(?![\s_])((?:[^_]|(?<=[\p{L}\p{N}])_(?=[\p{L}\p{N}]))*?[^\s_])_(?![\p{L}\p{N}_])/gu,
        "$1<em>$2</em>"
      )
      .replace(/(^|[^~])~~(?![\s~])((?:[^~]|~(?!~))*?[^\s~])~~(?!~)/g, "$1<del>$2</del>")
      .replace(/(^|[^~\p{L}\p{N}])~(?![\s~])([^~\n]*?[^\s~])~(?![~\p{L}\p{N}])/gu, "$1<del>$2</del>");
  }

  /**
   * Inline Markdown → HTML. A single left-to-right tokenizer claims code
   * spans, escapes, math, autolinks, raw tags and links (in CommonMark
   * precedence order by position); the remaining text is escaped, then
   * emphasis runs over it, then placeholders are restored.
   */
  function inline(src, ctx, noLinks) {
    var stash = [];
    var n = src.length;
    var out = "";
    var textStart = 0;
    var i = 0;

    function put(html) {
      stash.push(html);
      return "\u0000" + (stash.length - 1) + "\u0001";
    }
    function flush(end) {
      if (end > textStart) out += emoji(escapeHtml(src.slice(textStart, end)));
    }

    function backslash(at) {
      var nx = src[at + 1];
      if (nx === "\n") return { html: put("<br>") + "\n", end: at + 2 };
      if (nx === "(") {
        var e = src.indexOf("\\)", at + 2);
        if (e > at + 2 && e - at < SCAN_LIMIT) {
          return { html: put(mathSpan(src.slice(at + 2, e), false)), end: e + 2 };
        }
      }
      if (nx === "[") {
        // \[…\] doubles as an escaped bracket; only treat TeX-looking
        // content as display math.
        var e2 = src.indexOf("\\]", at + 2);
        if (e2 > at + 2 && e2 - at < SCAN_LIMIT) {
          var tex = src.slice(at + 2, e2);
          if (/[\\^_{}=]/.test(tex)) return { html: put(mathSpan(tex, true)), end: e2 + 2 };
        }
      }
      if (nx !== undefined && PUNCT.test(nx)) return { html: put(escapeHtml(nx)), end: at + 2 };
      return null;
    }

    function codeSpan(at) {
      var len = 1;
      while (src[at + len] === "`") len++;
      var j = at + len;
      var limit = Math.min(n, at + 20000);
      while (j < limit) {
        var k = src.indexOf("`", j);
        if (k === -1 || k >= limit) break;
        var run = 1;
        while (src[k + run] === "`") run++;
        if (run === len) {
          var code = src.slice(at + len, k).replace(/\n/g, " ");
          if (code.length > 1 && code[0] === " " && code[code.length - 1] === " " && code.trim()) {
            code = code.slice(1, -1);
          }
          return { html: put("<code>" + escapeHtml(code) + "</code>"), end: k + run };
        }
        j = k + run;
      }
      return { html: src.slice(at, at + len), end: at + len }; // literal run
    }

    function dollar(at) {
      if (src[at + 1] === "$") {
        var e = src.indexOf("$$", at + 2);
        if (e > at + 2 && e - at < SCAN_LIMIT && src.slice(at + 2, e).trim()) {
          return { html: put(mathSpan(src.slice(at + 2, e), true)), end: e + 2 };
        }
        return { html: "$$", end: at + 2 };
      }
      // Pandoc rules: no space after the opener, none before the closer,
      // and the closer is not followed by a digit — so "$5 and $10" stays
      // text.
      var first = src[at + 1];
      if (first === undefined || /\s/.test(first)) return null;
      var limit = Math.min(n, at + 1000);
      for (var j = at + 1; j < limit; j++) {
        var ch = src[j];
        if (ch === "\\") {
          j++;
          continue;
        }
        if (ch === "$") {
          if (/\s/.test(src[j - 1]) || /\d/.test(src[j + 1] || "")) return null;
          return { html: put(mathSpan(src.slice(at + 1, j), false)), end: j + 1 };
        }
      }
      return null;
    }

    function angle(at) {
      var m;
      RE_AUTOLINK.lastIndex = at;
      if ((m = RE_AUTOLINK.exec(src))) {
        var u = safeUrl(m[1]);
        return {
          html: u ? put('<a href="' + escapeHtml(u) + '">' + escapeHtml(m[1]) + "</a>") : escapeHtml(m[0]),
          end: at + m[0].length,
        };
      }
      RE_EMAIL.lastIndex = at;
      if ((m = RE_EMAIL.exec(src))) {
        return {
          html: put('<a href="mailto:' + escapeHtml(m[1]) + '">' + escapeHtml(m[1]) + "</a>"),
          end: at + m[0].length,
        };
      }
      RE_COMMENT.lastIndex = at;
      if ((m = RE_COMMENT.exec(src))) return { html: "", end: at + m[0].length };
      RE_TAG.lastIndex = at;
      if ((m = RE_TAG.exec(src))) return { html: put(tagFilter(m[0])), end: at + m[0].length };
      return null;
    }

    /** Index of the `]` matching the `[` at `open`, skipping code/escapes. */
    function bracketClose(open) {
      var depth = 0;
      var limit = Math.min(n, open + SCAN_LIMIT);
      for (var j = open; j < limit; j++) {
        var ch = src[j];
        if (ch === "\\") {
          j++;
        } else if (ch === "`") {
          var len = 1;
          while (src[j + len] === "`") len++;
          var k = src.indexOf(src.substr(j, len), j + len);
          j = k !== -1 && k < limit ? k + len - 1 : j + len - 1;
        } else if (ch === "[") {
          depth++;
        } else if (ch === "]" && --depth === 0) {
          return j;
        }
      }
      return -1;
    }

    /** Parse `(dest "title")` starting at the `(`. */
    function inlineDest(p) {
      var j = p + 1;
      while (j < n && /[ \t\n]/.test(src[j])) j++;
      var dest;
      if (src[j] === "<") {
        var k = src.indexOf(">", j + 1);
        if (k === -1 || /[\n<]/.test(src.slice(j + 1, k))) return null;
        dest = src.slice(j + 1, k);
        j = k + 1;
      } else {
        var start = j;
        var depth = 0;
        while (j < n) {
          var ch = src[j];
          if (ch === "\\" && PUNCT.test(src[j + 1] || "")) {
            j += 2;
            continue;
          }
          if (ch === "(") depth++;
          else if (ch === ")") {
            if (depth === 0) break;
            depth--;
          } else if (/\s/.test(ch)) break;
          j++;
        }
        if (depth !== 0) return null;
        dest = src.slice(start, j);
      }
      while (j < n && /[ \t\n]/.test(src[j])) j++;
      var title = null;
      var q = src[j];
      if (q === '"' || q === "'" || q === "(") {
        var closeQ = q === "(" ? ")" : q;
        var t = j + 1;
        while (t < n && src[t] !== closeQ) t += src[t] === "\\" ? 2 : 1;
        if (t >= n) return null;
        title = decodeRefs(unescapeMd(src.slice(j + 1, t)));
        j = t + 1;
        while (j < n && /[ \t\n]/.test(src[j])) j++;
      }
      if (src[j] !== ")") return null;
      return { dest: decodeRefs(unescapeMd(dest)), title: title, end: j + 1 };
    }

    function link(at) {
      var isImg = src[at] === "!";
      var open = isImg ? at + 1 : at;
      var close = bracketClose(open);
      if (close < 0) return null;
      var label = src.slice(open + 1, close);

      // Not inside link text or alt text: a link can't nest, and alt text
      // can't hold the ↩ target.
      if (!isImg && !noLinks && label[0] === "^" && src[close + 1] !== "(") {
        var fn = footnoteRef(label.slice(1), ctx);
        if (fn) return { html: put(fn), end: close + 1 };
      }

      var dest = null;
      var title = null;
      var end = close + 1;
      if (src[close + 1] === "(") {
        var d = inlineDest(close + 1);
        if (d) {
          dest = d.dest;
          title = d.title;
          end = d.end;
        }
      }
      if (dest === null) {
        var refLabel = label;
        var refEnd = close + 1;
        if (src[close + 1] === "[") {
          var c2 = src.indexOf("]", close + 2);
          if (c2 !== -1 && c2 - close < 1000) {
            var inner = src.slice(close + 2, c2);
            if (inner.trim()) refLabel = inner;
            refEnd = c2 + 1;
          }
        }
        if (!refLabel.trim()) return null;
        var def = ctx.refs[normalizeLabel(refLabel)];
        if (!def) return null;
        dest = def.href;
        title = def.title;
        end = refEnd;
      }

      var titleAttr = title ? ' title="' + escapeHtml(title) + '"' : "";
      if (isImg) {
        var alt = htmlToText(inline(label, ctx, true));
        var src2 = safeUrl(dest, true);
        if (!src2) return { html: escapeHtml(alt), end: end };
        return {
          html: put('<img src="' + escapeHtml(src2) + '" alt="' + escapeHtml(alt) + '"' + titleAttr + ">"),
          end: end,
        };
      }
      if (noLinks) return null; // no links inside link text
      var labelHtml = inline(label, ctx, true);
      var href = safeUrl(dest, false);
      if (!href) return { html: put(labelHtml), end: end };
      return {
        html: put('<a href="' + escapeHtml(href) + '"' + titleAttr + ">" + labelHtml + "</a>"),
        end: end,
      };
    }

    /** GFM extended autolink: bare https://… or www.… in running text. */
    function bareUrl(at) {
      if (at > 0 && !/[\s(*_~"']/.test(src[at - 1])) return null;
      RE_BARE_URL.lastIndex = at;
      var m = RE_BARE_URL.exec(src);
      if (!m) return null;
      var url = m[0];
      for (;;) {
        var last = url[url.length - 1];
        if (/[?!.,:*_~'";]/.test(last)) {
          url = url.slice(0, -1);
        } else if (last === ")" && (url.match(/\)/g) || []).length > (url.match(/\(/g) || []).length) {
          url = url.slice(0, -1);
        } else if (/&[a-z0-9]+;$/i.test(url)) {
          url = url.replace(/&[a-z0-9]+;$/i, "");
        } else break;
      }
      var host = url.replace(/^(?:https?:\/\/|www\.)/i, "");
      if (!/^[\w-]+(?:\.[\w-]+)*/.test(host)) return null;
      if (/^www\./i.test(url) && host.indexOf(".") === -1) return null;
      var href = /^www\./i.test(url) ? "http://" + url : url;
      return { html: put('<a href="' + escapeHtml(href) + '">' + escapeHtml(url) + "</a>"), end: at + url.length };
    }

    function newline(at) {
      var k = at;
      while (k > textStart && src[k - 1] === " ") k--;
      if (at - k >= 2) return { from: k, html: put("<br>") + "\n", end: at + 1 };
      return null;
    }

    while (i < n) {
      var c = src[i];
      var r = null;
      if (c === "\\") r = backslash(i);
      else if (c === "`") r = codeSpan(i);
      else if (c === "$") r = dollar(i);
      else if (c === "<") r = angle(i);
      else if (c === "[" || (c === "!" && src[i + 1] === "[")) r = link(i);
      else if (c === "\n") r = newline(i);
      else if (!noLinks && (c === "h" || c === "H" || c === "w" || c === "W")) r = bareUrl(i);
      if (r) {
        flush(r.from !== undefined ? r.from : i);
        out += r.html;
        i = r.end;
        textStart = i;
      } else {
        i++;
      }
    }
    flush(n);

    return emphasis(out).replace(/\u0000(\d+)\u0001/g, function (_, k) {
      return stash[Number(k)];
    });
  }

  // ---------------------------------------------------------------------
  // Footnotes, headings
  // ---------------------------------------------------------------------

  function noteSlug(key) {
    return key.replace(/[^\p{L}\p{N}_-]/gu, "-");
  }

  function footnoteRef(id, ctx) {
    var key = id.toLowerCase();
    if (!(key in ctx.notes)) return null;
    var num = ctx.noteNums[key];
    if (!num) {
      ctx.noteOrder.push(key);
      num = ctx.noteNums[key] = ctx.noteOrder.length;
      ctx.noteRefs[key] = 0;
    }
    var count = ++ctx.noteRefs[key];
    var sid = noteSlug(key);
    return (
      '<sup class="footnote-ref"><a href="#fn-' + sid + '" id="fnref-' + sid +
      (count > 1 ? "-" + count : "") + '">' + num + "</a></sup>"
    );
  }

  function footnotesHtml(ctx) {
    if (!ctx.noteOrder.length) return "";
    var items = [];
    // Footnote bodies may reference further notes; the order list grows.
    for (var k = 0; k < ctx.noteOrder.length; k++) {
      var key = ctx.noteOrder[k];
      var sid = noteSlug(key);
      var body = parseBlocks(ctx.notes[key], ctx, false);
      var back =
        '<a href="#fnref-' + sid + '" class="footnote-backref" title="Back to reference">\u21a9\ufe0e</a>';
      body = /<\/p>$/.test(body) ? body.replace(/<\/p>$/, " " + back + "</p>") : body + " " + back;
      items.push('<li id="fn-' + sid + '">' + body + "</li>");
    }
    return '<section class="footnotes"><ol>' + items.join("") + "</ol></section>";
  }

  /** GitHub-style anchor slug, de-duplicated per document. */
  function slug(innerHtml, ctx) {
    var base = htmlToText(innerHtml)
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
      .replace(/ /g, "-");
    if (!base) base = "section";
    if (!(base in ctx.slugs)) {
      ctx.slugs[base] = 0;
      return base;
    }
    var k = ctx.slugs[base];
    var id;
    do {
      k++;
      id = base + "-" + k;
    } while (id in ctx.slugs);
    ctx.slugs[base] = k;
    ctx.slugs[id] = 0;
    return id;
  }

  function heading(level, raw, ctx) {
    var inner = inline(raw.trim(), ctx);
    return "<h" + level + ' id="' + escapeHtml(slug(inner, ctx)) + '">' + inner + "</h" + level + ">";
  }

  // ---------------------------------------------------------------------
  // Block parser
  // ---------------------------------------------------------------------

  var RE_FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
  var RE_ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
  var RE_SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
  var RE_HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  var RE_LIST = /^( {0,3})([-*+]|\d{1,9}[.)])(?:([ \t]+)(.*))?$/;
  var RE_BQ = /^ {0,3}> ?/;
  var RE_ALERT = /^ {0,3}\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(.*)$/i;
  var RE_REFDEF = /^ {0,3}\[((?:[^\]\\]|\\.)+)\]:[ \t]*(<[^>\n]*>|\S+)(?:[ \t]+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^)\\]|\\.)*\)))?[ \t]*$/;
  var RE_FOOTDEF = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]?(.*)$/;
  var RE_HTML_COMMENT = /^ {0,3}<!--/;
  var RE_HTML_RAW = /^ {0,3}<(script|pre|style|textarea)(?:[ \t>]|$)/i;
  var RE_HTML_BLOCK = new RegExp(
    "^ {0,3}</?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|" +
      "dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|" +
      "iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|picture|search|section|" +
      "summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[ \\t>]|/>|$)",
    "i"
  );
  var RE_HTML_LINE = /^ {0,3}(?:<[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>|<\/[A-Za-z][A-Za-z0-9-]*\s*>)[ \t]*$/;
  var ALERT_TITLES = { note: "Note", tip: "Tip", important: "Important", warning: "Warning", caution: "Caution" };

  function isBlank(line) {
    return line.trim() === "";
  }

  function fenceAt(line) {
    var m = RE_FENCE.exec(line);
    if (!m) return null;
    if (m[2][0] === "`" && m[3].indexOf("`") !== -1) return null; // ``` inline ```
    return m;
  }

  function fenceCloser(marker) {
    return new RegExp("^ {0,3}" + (marker[0] === "`" ? "`" : "~") + "{" + marker.length + ",}[ \\t]*$");
  }

  function codeBlock(info, text) {
    var lang = (/^\{?\.?([^\s{},]+)/.exec(info) || [])[1] || "";
    lang = lang.toLowerCase().replace(/[^\w+#.-]/g, "");
    if (lang === "math") return '<div class="math math-display">' + escapeHtml(text) + "</div>";
    return "<pre><code" + (lang ? ' class="language-' + lang + '"' : "") + ">" + escapeHtml(text) + "</code></pre>";
  }

  /** `$$ … $$` / `\[ … \]` display math as its own block. */
  function mathBlockAt(lines, i) {
    var t = lines[i].trim();
    var single = /^\$\$(.+)\$\$$/.exec(t);
    if (single && single[1].indexOf("$$") === -1) return { tex: single[1], end: i + 1 };
    // One-line \[…\] is also how people escape brackets: require TeX.
    single = /^\\\[(.+)\\\]$/.exec(t);
    if (single) return /[\\^_{}=]/.test(single[1]) ? { tex: single[1], end: i + 1 } : null;
    var open = /^(\$\$|\\\[)(.*)$/.exec(t);
    if (!open) return null;
    var closer = open[1] === "$$" ? "$$" : "\\]";
    if (open[2].indexOf(closer) !== -1) return null; // "$$a$$ and text" is inline
    var buf = open[2].trim() ? [open[2]] : [];
    var limit = Math.min(lines.length, i + 500);
    for (var j = i + 1; j < limit; j++) {
      var tj = lines[j].trim();
      if (tj.slice(-closer.length) === closer) {
        var last = tj.slice(0, -closer.length);
        if (last.trim()) buf.push(last);
        return { tex: buf.join("\n"), end: j + 1 };
      }
      buf.push(lines[j]);
    }
    return null;
  }

  /** CommonMark HTML blocks (types 1, 2, 6, 7). */
  function htmlBlockAt(lines, i, inParagraph) {
    var line = lines[i];
    var j;
    if (RE_HTML_COMMENT.test(line)) {
      for (j = i; j < lines.length && lines[j].indexOf("-->") === -1; j++);
      return { html: "", end: Math.min(j + 1, lines.length) };
    }
    var raw = RE_HTML_RAW.exec(line);
    if (raw) {
      var tag = raw[1].toLowerCase();
      var closeRe = new RegExp("</" + tag + "\\s*>", "i");
      for (j = i; j < lines.length && !closeRe.test(lines[j]); j++);
      if (j < lines.length) {
        // A closed <script>/<style> block is never shown; drop it whole.
        if (tag === "script" || tag === "style") return { html: "", end: j + 1 };
        return { html: tagFilter(lines.slice(i, j + 1).join("\n")), end: j + 1 };
      }
      // Unclosed: CommonMark runs it to the end of the document. End it at
      // the first blank line instead, shown as text.
      for (j = i; j < lines.length && !isBlank(lines[j]); j++);
      return { html: tagFilter(lines.slice(i, j).join("\n")), end: j };
    }
    if (RE_HTML_BLOCK.test(line) || (!inParagraph && RE_HTML_LINE.test(line))) {
      for (j = i; j < lines.length && !isBlank(lines[j]); j++);
      return { html: tagFilter(lines.slice(i, j).join("\n")), end: j };
    }
    return null;
  }

  function splitRow(line) {
    var t = line.trim();
    if (t[0] === "|") t = t.slice(1);
    if (t[t.length - 1] === "|" && t[t.length - 2] !== "\\") t = t.slice(0, -1);
    return t.split(/(?<!\\)\|/).map(function (c) {
      return c.trim().replace(/\\\|/g, "|");
    });
  }

  function isDelimRow(line) {
    if (line.indexOf("|") === -1 || line.indexOf("-") === -1) return false;
    return splitRow(line).every(function (c) {
      return /^:?-+:?$/.test(c);
    });
  }

  function tableAt(lines, i, ctx) {
    var line = lines[i];
    if (line.indexOf("|") === -1 || i + 1 >= lines.length || !isDelimRow(lines[i + 1])) return null;
    var head = splitRow(line);
    var aligns = splitRow(lines[i + 1]).map(function (c) {
      if (/^:-+:$/.test(c)) return "center";
      if (/-:$/.test(c)) return "right";
      if (/^:-/.test(c)) return "left";
      return "";
    });
    if (head.length !== aligns.length) return null;
    var rows = [];
    var j = i + 2;
    while (
      j < lines.length &&
      !isBlank(lines[j]) &&
      !fenceAt(lines[j]) &&
      !RE_ATX.test(lines[j]) &&
      !RE_BQ.test(lines[j]) &&
      !RE_HR.test(lines[j]) &&
      !RE_HTML_BLOCK.test(lines[j])
    ) {
      rows.push(splitRow(lines[j]));
      j++;
    }
    function row(cells, tag) {
      var html = "<tr>";
      for (var c = 0; c < head.length; c++) {
        var a = aligns[c] ? ' align="' + aligns[c] + '"' : "";
        html += "<" + tag + a + ">" + inline(cells[c] || "", ctx) + "</" + tag + ">";
      }
      return html + "</tr>";
    }
    var html = "<table><thead>" + row(head, "th") + "</thead>";
    if (rows.length) {
      html += "<tbody>" + rows.map(function (r) {
        return row(r, "td");
      }).join("") + "</tbody>";
    }
    return { html: html + "</table>", end: j };
  }

  /** Can `lines[j]` start a block that ends an open paragraph? */
  function interrupts(lines, j) {
    var l = lines[j];
    if (fenceAt(l) || RE_ATX.test(l) || RE_HR.test(l) || RE_BQ.test(l)) return true;
    if (RE_HTML_COMMENT.test(l) || RE_HTML_RAW.test(l) || RE_HTML_BLOCK.test(l)) return true;
    if (/^ {0,3}(?:\$\$|\\\[)/.test(l) && mathBlockAt(lines, j)) return true;
    var m = RE_LIST.exec(l);
    if (m && m[4] && m[4].trim() && (!/\d/.test(m[2]) || parseInt(m[2], 10) === 1)) return true;
    if (l.indexOf("|") !== -1 && j + 1 < lines.length && isDelimRow(lines[j + 1])) {
      return splitRow(l).length === splitRow(lines[j + 1]).length;
    }
    return false;
  }

  function paragraph(lines, i, ctx, tight) {
    var buf = [lines[i].replace(/^[ \t]+/, "")];
    var j = i + 1;
    while (j < lines.length) {
      var l = lines[j];
      if (isBlank(l)) break;
      var st = RE_SETEXT.exec(l);
      if (st) {
        return { html: heading(st[1][0] === "=" ? 1 : 2, buf.join("\n"), ctx), end: j + 1 };
      }
      if (interrupts(lines, j)) break;
      buf.push(l.replace(/^[ \t]+/, ""));
      j++;
    }
    var html = inline(buf.join("\n").replace(/[ \t]+$/, ""), ctx);
    return { html: tight ? html : "<p>" + html + "</p>", end: j };
  }

  function blockquote(lines, i, ctx) {
    var buf = [];
    var j = i;
    while (j < lines.length) {
      var l = lines[j];
      if (RE_BQ.test(l)) {
        buf.push(l.replace(RE_BQ, ""));
      } else if (!isBlank(l) && buf.length && !isBlank(buf[buf.length - 1]) && !interrupts(lines, j)) {
        buf.push(l); // lazy continuation of a quoted paragraph
      } else {
        break;
      }
      j++;
    }
    var alert = buf.length ? RE_ALERT.exec(buf[0]) : null;
    if (alert) {
      var kind = alert[1].toLowerCase();
      var rest = alert[2].trim() ? [alert[2]].concat(buf.slice(1)) : buf.slice(1);
      return {
        html:
          '<div class="markdown-alert markdown-alert-' + kind + '"><p class="markdown-alert-title">' +
          ALERT_TITLES[kind] + "</p>" + parseBlocks(rest, ctx, false) + "</div>",
        end: j,
      };
    }
    return { html: "<blockquote>" + parseBlocks(buf, ctx, false) + "</blockquote>", end: j };
  }

  function listMarker(m) {
    var ordered = /\d/.test(m[2]);
    return { ordered: ordered, ch: ordered ? m[2].slice(-1) : m[2] };
  }

  /**
   * Lists with arbitrary nesting. An item owns every following line
   * indented to its content column (W), plus lazy paragraph lines. It
   * also owns marker lines indented 2+ past its own marker, so the common
   * "1. item\n  - child" shape nests the way the author meant.
   */
  function list(lines, i, ctx) {
    var first = listMarker(RE_LIST.exec(lines[i]));
    var startNum = first.ordered ? parseInt(lines[i].trim(), 10) : 1;
    var items = [];
    var loose = false;

    while (i < lines.length) {
      var m = RE_LIST.exec(lines[i]);
      if (!m || RE_HR.test(lines[i])) break;
      var kind = listMarker(m);
      if (kind.ordered !== first.ordered || kind.ch !== first.ch) break;

      var markerIndent = m[1].length;
      var spaces = m[3] ? m[3].length : 0;
      var content = m[4] || "";
      var W = markerIndent + m[2].length + (content === "" || spaces > 4 ? 1 : spaces);
      if (spaces > 4 && content) content = new Array(spaces).join(" ") + content;
      var itemLines = [content];
      var sawBlank = false;
      var blankInside = false;
      i++;

      while (i < lines.length) {
        var l = lines[i];
        if (isBlank(l)) {
          itemLines.push("");
          sawBlank = true;
          i++;
          continue;
        }
        var ind = /^ */.exec(l)[0].length;
        if (ind >= W) {
          if (sawBlank) blankInside = true;
          itemLines.push(l.slice(W));
          sawBlank = false;
          i++;
          continue;
        }
        if (RE_LIST.test(l) && !RE_HR.test(l)) {
          if (ind >= markerIndent + 2) {
            if (sawBlank) blankInside = true;
            W = ind;
            itemLines.push(l.slice(W));
            sawBlank = false;
            i++;
            continue;
          }
          break; // sibling item, or a different list
        }
        if (!sawBlank && !interrupts(lines, i)) {
          itemLines.push(l.replace(/^ +/, ""));
          i++;
          continue;
        }
        break;
      }

      var trailingBlank = false;
      while (itemLines.length && itemLines[itemLines.length - 1] === "") {
        itemLines.pop();
        trailingBlank = true;
      }
      if (blankInside) loose = true;
      items.push({ lines: itemLines, trailingBlank: trailingBlank });
    }
    for (var k = 0; k < items.length - 1; k++) if (items[k].trailingBlank) loose = true;

    var hasTask = false;
    var html = items.map(function (it) {
      var body = it.lines;
      var task = /^\[([ xX])\](?:[ \t]+(.*))?$/.exec(body[0] || "");
      if (task) {
        hasTask = true;
        body = [task[2] || ""].concat(body.slice(1));
      }
      var inner = parseBlocks(body, ctx, !loose);
      if (!task) return "<li>" + inner + "</li>";
      var box = '<input type="checkbox" disabled' + (task[1] === " " ? "" : " checked") + "> ";
      inner = inner.indexOf("<p>") === 0 ? "<p>" + box + inner.slice(3) : box + inner;
      return '<li class="task-list-item">' + inner + "</li>";
    }).join("");

    var cls = hasTask ? ' class="contains-task-list"' : "";
    if (first.ordered) {
      var start = startNum !== 1 ? ' start="' + startNum + '"' : "";
      return { html: "<ol" + start + cls + ">" + html + "</ol>", end: i };
    }
    return { html: "<ul" + cls + ">" + html + "</ul>", end: i };
  }

  function parseBlocks(lines, ctx, tight) {
    var out = [];
    var i = 0;
    var n = lines.length;
    var m, r;
    ctx.depth++;
    var nestOk = ctx.depth < MAX_DEPTH;

    while (i < n) {
      var line = lines[i];
      if (isBlank(line)) {
        i++;
        continue;
      }

      if ((m = fenceAt(line))) {
        var indent = m[1].length;
        var closer = fenceCloser(m[2]);
        var strip = new RegExp("^ {0," + indent + "}");
        var buf = [];
        for (i++; i < n && !closer.test(lines[i]); i++) buf.push(indent ? lines[i].replace(strip, "") : lines[i]);
        i++; // closing fence (or end of container)
        out.push(codeBlock(m[3].trim(), buf.join("\n")));
        continue;
      }

      if (/^ {0,3}(?:\$\$|\\\[)/.test(line) && (r = mathBlockAt(lines, i))) {
        out.push('<div class="math math-display">' + escapeHtml(r.tex) + "</div>");
        i = r.end;
        continue;
      }

      if (/^ {4}/.test(line)) {
        var code = [];
        while (i < n && (/^ {4}/.test(lines[i]) || isBlank(lines[i]))) code.push(lines[i++].slice(4));
        while (code.length && isBlank(code[code.length - 1])) code.pop();
        out.push("<pre><code>" + escapeHtml(code.join("\n")) + "</code></pre>");
        continue;
      }

      if (line.indexOf("<") !== -1 && (r = htmlBlockAt(lines, i, false))) {
        if (r.html) out.push(r.html);
        i = r.end;
        continue;
      }

      if ((m = RE_ATX.exec(line))) {
        out.push(heading(m[1].length, m[2] || "", ctx));
        i++;
        continue;
      }

      if (RE_HR.test(line)) {
        out.push("<hr>");
        i++;
        continue;
      }

      if ((r = tableAt(lines, i, ctx))) {
        out.push(r.html);
        i = r.end;
        continue;
      }

      if (nestOk && RE_BQ.test(line)) {
        r = blockquote(lines, i, ctx);
        out.push(r.html);
        i = r.end;
        continue;
      }

      if (nestOk && RE_LIST.test(line)) {
        r = list(lines, i, ctx);
        out.push(r.html);
        i = r.end;
        continue;
      }

      r = paragraph(lines, i, ctx, tight);
      out.push(r.html);
      i = r.end;
    }

    ctx.depth--;
    return out.join(tight ? "" : "\n");
  }

  // ---------------------------------------------------------------------
  // Document-level passes
  // ---------------------------------------------------------------------

  /** YAML (---) or TOML (+++) front matter, shown collapsed. */
  function frontMatter(lines) {
    var fence = lines[0];
    if (fence !== "---" && fence !== "+++") return null;
    var close = fence === "---" ? /^(?:---|\.\.\.)\s*$/ : /^\+\+\+\s*$/;
    var limit = Math.min(lines.length, 500);
    for (var j = 1; j < limit; j++) {
      if (!close.test(lines[j])) continue;
      var body = lines.slice(1, j);
      var looksLikeData = body.some(function (l) {
        return /^["']?[\w-][\w .-]*["']?\s*[:=]/.test(l);
      });
      if (!looksLikeData) return null;
      var lang = fence === "---" ? "yaml" : "toml";
      return {
        html:
          '<details class="frontmatter"><summary>Front matter</summary><pre><code class="language-' + lang + '">' +
          escapeHtml(body.join("\n")) + "</code></pre></details>",
        end: j + 1,
      };
    }
    return null;
  }

  /**
   * Pull reference definitions and footnote bodies out of the document
   * (outside fenced code) so references can precede their definitions.
   */
  function collectDefinitions(lines, ctx) {
    var out = [];
    var fence = null;
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (fence) {
        out.push(l);
        if (fence.test(l)) fence = null;
        continue;
      }
      var fm = fenceAt(l);
      if (fm) {
        fence = fenceCloser(fm[2]);
        out.push(l);
        continue;
      }
      var f = RE_FOOTDEF.exec(l);
      if (f) {
        var body = [f[2]];
        while (i + 1 < lines.length) {
          var nx = lines[i + 1];
          if (/^ {2,}\S/.test(nx)) {
            body.push(nx.replace(/^ {1,4}/, ""));
            i++;
          } else if (isBlank(nx)) {
            var k = i + 1;
            while (k < lines.length && isBlank(lines[k])) k++;
            if (k < lines.length && /^ {2,}\S/.test(lines[k])) {
              for (; i + 1 < k; i++) body.push("");
            } else break;
          } else if (
            !isBlank(body[body.length - 1]) &&
            !RE_FOOTDEF.test(nx) &&
            !RE_REFDEF.test(nx) &&
            !interrupts(lines, i + 1)
          ) {
            body.push(nx); // lazy continuation
            i++;
          } else break;
        }
        var key = f[1].toLowerCase();
        if (!(key in ctx.notes)) ctx.notes[key] = body;
        out.push("");
        continue;
      }
      var r = RE_REFDEF.exec(l);
      if (r && r[1][0] !== "^") {
        var label = normalizeLabel(r[1]);
        if (!(label in ctx.refs)) {
          var href = r[2][0] === "<" ? r[2].slice(1, -1) : r[2];
          ctx.refs[label] = {
            href: decodeRefs(unescapeMd(href)),
            title: r[3] ? decodeRefs(unescapeMd(r[3].slice(1, -1))) : null,
          };
        }
        out.push("");
        continue;
      }
      out.push(l);
    }
    return out;
  }

  /** Markdown → unsanitized HTML string (internal; always sanitize). */
  function toHtml(src) {
    var text = String(src == null ? "" : src)
      .replace(/^\uFEFF/, "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0000\u0001]/g, "\uFFFD"); // reserved for placeholders
    var lines = text.split("\n").map(expandLeadingTabs);
    var ctx = {
      refs: Object.create(null),
      notes: Object.create(null),
      noteNums: Object.create(null),
      noteRefs: Object.create(null),
      noteOrder: [],
      slugs: Object.create(null),
      depth: 0,
    };
    var parts = [];
    var fm = frontMatter(lines);
    if (fm) {
      parts.push(fm.html);
      lines = lines.slice(fm.end);
    }
    lines = collectDefinitions(lines, ctx);
    parts.push(parseBlocks(lines, ctx, false));
    parts.push(footnotesHtml(ctx));
    return parts.join("\n");
  }

  /** Render Markdown to a sanitized HTML string. */
  function render(src, opts) {
    return sanitizeToString(toHtml(src), opts);
  }

  /**
   * Render Markdown to fresh, sanitized nodes owned by `targetDoc`; the
   * way pages should insert output (no string round trip).
   */
  function renderFragment(src, targetDoc, opts) {
    return sanitizeToFragment(toHtml(src), targetDoc || document, opts);
  }

  /** Sanitize arbitrary HTML to a string with the same allowlist. */
  function sanitize(html) {
    return sanitizeToString(String(html));
  }

  window.RenderMd = { render: render, renderFragment: renderFragment, sanitize: sanitize };
})();
