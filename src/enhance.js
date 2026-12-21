/**
 * enhance.js — progressive upgrades for a rendered Markdown tree.
 *
 * Runs after markdown.js has inserted sanitized nodes. Cheap work happens
 * inline (heading anchors, copy buttons). Heavy renderers are loaded only
 * if the document needs them, through a caller-supplied loader:
 *
 *   katex    .math-inline / .math-display     (~270 KB + ~350 KB fonts)
 *   hljs     pre > code.language-*           (~135 KB)
 *   mermaid  pre > code.language-mermaid     (~2.6 MB)
 *
 * Content scripts load them via the service worker (chrome.scripting into
 * this isolated world); the popup loads them with <script> tags.
 *
 * Library output is trusted. KaTeX runs with trust:false, so \href,
 * \htmlClass and the like are disabled. highlight.js escapes its input.
 * Mermaid runs with securityLevel "strict", which sanitizes labels with
 * DOMPurify and disables click handlers.
 *
 * Exposes window.RenderMdEnhance = { enhance, retheme }.
 */
(function () {
  "use strict";

  if (window.RenderMdEnhance && typeof window.RenderMdEnhance.enhance === "function") return;

  var MAX_HIGHLIGHT_CHARS = 100000; // skip highlighting giant blocks
  var FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif';
  var mermaidSource = new WeakMap(); // container -> diagram text
  var mermaidSeq = 0;
  var katexFontsAdded = false;

  // Icons are inline SVG elements, not CSS data: URLs, so a strict page
  // CSP (img-src 'none', as on raw.githubusercontent.com) can't block them.
  var SVG_NS = "http://www.w3.org/2000/svg";
  var ICONS = {
    note: ["M1.75 8a6.25 6.25 0 1 0 12.5 0a6.25 6.25 0 1 0-12.5 0", "M8 7.25v4M8 4.75v.01"],
    tip: [
      "M6 14.25h4M6.25 12h3.5",
      "M8 1.75a4.25 4.25 0 0 0-2.4 7.76c.5.35.65.85.65 1.49v1h3.5v-1c0-.64.15-1.14.65-1.49A4.25 4.25 0 0 0 8 1.75z",
    ],
    important: ["M2.25 2.25h11.5v8.5H8l-3.25 3v-3h-2.5z", "M8 4.75V7.5M8 9v.01"],
    warning: ["M8 1.75 14.75 13.75H1.25z", "M8 6.25v3.25M8 11.5v.01"],
    caution: ["M5.3 1.75h5.4l3.55 3.55v5.4l-3.55 3.55H5.3l-3.55-3.55V5.3z", "M8 4.75v3.5M8 10.75v.01"],
    file: ["M3.5 1.75h6l3 3v9.5h-9z", "M9.5 1.75v3h3"],
  };

  /** A 16px stroke icon as an SVG element (inherits currentColor). */
  function icon(name) {
    var svg = document.createElementNS(SVG_NS, "svg");
    var attrs = {
      class: "renderdotmd-icon", viewBox: "0 0 16 16", width: "16", height: "16", fill: "none",
      stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round",
      "stroke-linejoin": "round", "aria-hidden": "true",
    };
    Object.keys(attrs).forEach(function (k) {
      svg.setAttribute(k, attrs[k]);
    });
    (ICONS[name] || []).forEach(function (d) {
      var path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
    });
    return svg;
  }

  function each(list, fn) {
    Array.prototype.forEach.call(list, fn);
  }

  function langOf(code) {
    var m = /(?:^|\s)language-([\w+#.-]+)/.exec(code.className);
    return m ? m[1].toLowerCase() : "";
  }

  /** Yield to the event loop so long jobs never freeze scrolling. */
  function idle() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  // ---------------------------------------------------------------------
  // Anchors, alert icons, copy buttons
  // ---------------------------------------------------------------------

  function addAlertIcons(root) {
    each(root.querySelectorAll(".markdown-alert-title"), function (title) {
      if (title.querySelector(".renderdotmd-icon")) return;
      var m = /markdown-alert-(note|tip|important|warning|caution)/.exec(title.parentNode.className);
      if (m) title.insertBefore(icon(m[1]), title.firstChild);
    });
  }

  function addAnchors(root) {
    each(root.querySelectorAll("h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]"), function (h) {
      if (h.querySelector(".renderdotmd-anchor")) return;
      var a = document.createElement("a");
      a.className = "renderdotmd-anchor";
      a.href = "#" + encodeURIComponent(h.id);
      a.setAttribute("aria-label", "Link to this section");
      h.insertBefore(a, h.firstChild);
    });
  }

  function legacyCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(
        function () {
          return true;
        },
        function () {
          return legacyCopy(text);
        }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function addCopyButtons(root) {
    each(root.querySelectorAll("pre"), function (pre) {
      var parent = pre.parentNode;
      if (!parent || (parent.classList && parent.classList.contains("renderdotmd-code"))) return;
      var code = pre.firstElementChild;
      if (code && langOf(code) === "mermaid") return;
      var wrap = document.createElement("div");
      wrap.className = "renderdotmd-code";
      parent.insertBefore(wrap, pre);
      wrap.appendChild(pre);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "renderdotmd-copy";
      btn.textContent = "Copy";
      btn.setAttribute("aria-label", "Copy code to clipboard");
      btn.addEventListener("click", function () {
        copyText(pre.textContent).then(function (ok) {
          btn.textContent = ok ? "Copied" : "Copy failed";
          btn.classList.toggle("is-done", ok);
          setTimeout(function () {
            btn.textContent = "Copy";
            btn.classList.remove("is-done");
          }, 1400);
        });
      });
      wrap.appendChild(btn);
    });
  }

  // ---------------------------------------------------------------------
  // Math (KaTeX)
  // ---------------------------------------------------------------------

  /**
   * Register KaTeX's fonts from in-memory bytes (vendor/katex/fonts.js).
   * FontFace(ArrayBuffer) fetches nothing, so no page CSP can block it.
   */
  function addKatexFonts() {
    var list = window.__renderdotmdKatexFonts;
    if (katexFontsAdded || !Array.isArray(list)) return;
    katexFontsAdded = true;
    list.forEach(function (f) {
      var bin = atob(f[3]);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      document.fonts.add(new FontFace(f[0], bytes, { weight: f[1], style: f[2], display: "block" }));
    });
    window.__renderdotmdKatexFonts = null; // release the base64 strings
  }

  function renderMath(root, load) {
    var nodes = root.querySelectorAll(".math-inline, .math-display");
    if (!nodes.length) return Promise.resolve();
    return Promise.all([load("katex"), load("katexFonts")]).then(function () {
      addKatexFonts();
      var katex = window.katex;
      each(nodes, function (el) {
        try {
          katex.render(el.textContent, el, {
            displayMode: el.classList.contains("math-display"),
            throwOnError: false,
            strict: "ignore",
            trust: false,
            maxSize: 50,
            maxExpand: 1000,
            output: "htmlAndMathml",
          });
        } catch (e) {
          el.classList.add("renderdotmd-math-error");
          el.title = String((e && e.message) || e);
        }
      });
    });
  }

  // ---------------------------------------------------------------------
  // Syntax highlighting (highlight.js)
  // ---------------------------------------------------------------------

  function highlight(root, load) {
    var blocks = Array.prototype.filter.call(root.querySelectorAll('pre > code[class*="language-"]'), function (el) {
      var lang = langOf(el);
      return lang && lang !== "mermaid" && el.textContent.length <= MAX_HIGHLIGHT_CHARS;
    });
    if (!blocks.length) return Promise.resolve();
    return load("hljs").then(async function () {
      var hljs = window.hljs;
      var t0 = performance.now();
      for (var k = 0; k < blocks.length; k++) {
        var el = blocks[k];
        var lang = langOf(el);
        if (!hljs.getLanguage(lang)) continue;
        try {
          el.innerHTML = hljs.highlight(el.textContent, { language: lang, ignoreIllegals: true }).value;
          el.classList.add("hljs");
        } catch (e) {
          /* leave the block plain */
        }
        if (performance.now() - t0 > 12) {
          await idle();
          t0 = performance.now();
        }
      }
    });
  }

  // ---------------------------------------------------------------------
  // Diagrams (Mermaid)
  // ---------------------------------------------------------------------

  /** Wrap each mermaid block; its source stays visible until rendered. */
  function prepareMermaid(root) {
    var figs = [];
    each(root.querySelectorAll("pre > code.language-mermaid"), function (code) {
      var pre = code.parentNode;
      var fig = document.createElement("div");
      fig.className = "renderdotmd-mermaid is-pending";
      mermaidSource.set(fig, code.textContent);
      pre.parentNode.replaceChild(fig, pre);
      fig.appendChild(pre);
      figs.push(fig);
    });
    return figs;
  }

  function mermaidError(fig, err) {
    var note = document.createElement("div");
    note.className = "renderdotmd-mermaid-note";
    var msg = String((err && (err.message || err.str)) || err || "Diagram error").split("\n")[0];
    note.textContent = "Mermaid: " + msg;
    var pre = document.createElement("pre");
    var code = document.createElement("code");
    code.textContent = mermaidSource.get(fig);
    pre.appendChild(code);
    fig.replaceChildren(note, pre);
    fig.classList.add("is-error");
  }

  function renderMermaid(figs, load, dark) {
    if (!figs.length) return Promise.resolve();
    return load("mermaid").then(async function () {
      var mermaid = window.mermaid;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: dark ? "dark" : "default",
        fontFamily: FONT,
        suppressErrorRendering: true,
      });
      for (var k = 0; k < figs.length; k++) {
        var fig = figs[k];
        var id = "renderdotmd-mermaid-" + ++mermaidSeq;
        try {
          var out = await mermaid.render(id, mermaidSource.get(fig));
          fig.innerHTML = out.svg;
          fig.classList.remove("is-error");
        } catch (e) {
          mermaidError(fig, e);
        } finally {
          fig.classList.remove("is-pending");
          var stray = document.getElementById("d" + id); // mermaid's scratch node
          if (stray) stray.remove();
        }
      }
    });
  }

  // ---------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------

  function settle(p) {
    return p.catch(function (e) {
      console.warn("[render.md]", e);
    });
  }

  /**
   * Upgrade `root` in place.
   * opts.load(name) → Promise   load "katex" | "katexFonts" | "hljs" | "mermaid"
   * opts.dark() → boolean       current effective theme
   * opts.anchors / opts.copy    default true
   */
  function enhance(root, opts) {
    if (opts.anchors !== false) addAnchors(root);
    addAlertIcons(root);
    if (opts.copy !== false) addCopyButtons(root);
    var figs = prepareMermaid(root);
    return Promise.all([
      settle(renderMath(root, opts.load)),
      settle(highlight(root, opts.load)),
      settle(renderMermaid(figs, opts.load, opts.dark ? opts.dark() : false)),
    ]);
  }

  /** Re-render diagrams for a new theme (KaTeX/hljs follow CSS vars). */
  function retheme(root, load, dark) {
    var figs = Array.prototype.filter.call(root.querySelectorAll(".renderdotmd-mermaid"), function (fig) {
      return mermaidSource.has(fig);
    });
    return settle(renderMermaid(figs, load, dark));
  }

  window.RenderMdEnhance = { enhance: enhance, retheme: retheme, icon: icon };
})();
