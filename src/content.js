/**
 * content.js — turn a plain-text Markdown view into a rendered page.
 *
 * Injected only on Markdown-looking URLs: the manifest's include_globs
 * keep this script and its CSS off every other page. It renders only when
 * the document really is the browser's plain-text viewer. A GitHub "blob"
 * page also ends in .md, but it is text/html and must be left alone.
 *
 * The original <body> children are detached, not destroyed, so
 * "Show source" is instant and lossless.
 *
 * Images from other origins are not loaded unless the user allows them
 * (setting, or the filebar's one-off "Load images" button): a Markdown
 * file must not be able to act as a tracking pixel.
 */
(function () {
  "use strict";

  // Capture globals before any document content exists (no DOM clobbering).
  var RenderMd = window.RenderMd;
  var Enhance = window.RenderMdEnhance;
  if (!RenderMd || typeof RenderMd.renderFragment !== "function") return;
  if (window.__renderdotmdContent === true) return; // injected twice
  window.__renderdotmdContent = true;

  var MD_PATH = /\.(?:md|markdown|mdown|mkd|mdx)$/i;
  var TEXT_TYPE = /^text\/(?:plain|markdown|x-markdown)$/i;
  var ROOT_ID = "renderdotmd-root";
  var CONTENT_PREFIX = "user-content-"; // markdown.js namespaces content ids
  var DEFAULTS = { enabled: true, theme: "auto", width: "narrow", remoteImages: false };

  var settings = Object.assign({}, DEFAULTS);
  var article = null; // the rendered <article>, when showing
  var original = null; // detached original body children
  var originalTitle = "";
  var forced = false; // rendered via the popup on a non-.md page
  var sourceMode = false; // user chose "Show source"; don't auto re-render
  var rawText = ""; // the Markdown being shown
  var imagesHere = false; // "Load images" clicked for this page
  // A render left by an instance of this script that is now orphaned (the
  // extension was updated or reloaded). Its source is unreachable from this
  // world, and rendering again would treat the rendered text as Markdown.
  var stale = !!document.getElementById(ROOT_ID) || document.documentElement.hasAttribute("data-renderdotmd");
  var libs = Object.create(null);
  var darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

  /** A .md URL displayed by the browser as plain text. */
  function isMarkdownDoc() {
    if (!MD_PATH.test(location.pathname)) return false;
    if (TEXT_TYPE.test(document.contentType || "")) return true;
    var b = document.body;
    return !!b && b.children.length === 1 && b.firstElementChild.tagName === "PRE";
  }

  function isDark() {
    return settings.theme === "dark" || (settings.theme !== "light" && darkQuery.matches);
  }

  function applyLook() {
    var html = document.documentElement;
    html.setAttribute("data-renderdotmd", isDark() ? "dark" : "light");
    html.setAttribute("data-renderdotmd-width", settings.width === "wide" ? "wide" : "narrow");
  }

  /** Ask the service worker to inject a vendored renderer into this frame. */
  function loadLib(name) {
    if (!libs[name]) {
      libs[name] = new Promise(function (resolve, reject) {
        chrome.runtime.sendMessage({ type: "renderdotmd:lib", name: name }, function (res) {
          var err = chrome.runtime.lastError;
          if (err || !res || !res.ok) {
            delete libs[name];
            reject(new Error((res && res.error) || (err && err.message) || "could not load " + name));
          } else {
            resolve();
          }
        });
      });
    }
    return libs[name];
  }

  function getRawText() {
    var pre = document.querySelector("body > pre");
    if (pre) return pre.textContent || ""; // textContent: no layout pass
    return document.body ? document.body.innerText || "" : "";
  }

  function fileName() {
    var last = location.pathname.split("/").pop() || "document.md";
    try {
      return decodeURIComponent(last);
    } catch (e) {
      return last;
    }
  }

  /** Scroll to #x, which content carries as id="user-content-x". */
  function scrollToHash() {
    if (!article || !location.hash || location.hash.length < 2) return;
    var id;
    try {
      id = decodeURIComponent(location.hash.slice(1));
    } catch (e) {
      id = location.hash.slice(1);
    }
    var el = document.getElementById(CONTENT_PREFIX + id) || document.getElementById(id);
    if (el && article.contains(el)) el.scrollIntoView();
  }

  /** Fill the article from rawText under the current image policy. */
  function fillArticle() {
    article.replaceChildren(
      RenderMd.renderFragment(rawText, document, { remoteImages: settings.remoteImages === true || imagesHere })
    );
    var bar = document.querySelector("body > .renderdotmd-filebar");
    var old = bar && bar.querySelector(".renderdotmd-filebar-btn");
    if (old) old.remove();
    var blocked = article.querySelectorAll(".renderdotmd-blocked-img").length;
    if (bar && blocked) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "renderdotmd-filebar-btn";
      btn.textContent = "Load " + blocked + (blocked === 1 ? " remote image" : " remote images");
      btn.title = "Images from other sites are not loaded, so opening a file can't be tracked.";
      btn.addEventListener("click", function () {
        imagesHere = true;
        fillArticle();
      });
      bar.appendChild(btn);
    }
    scrollToHash();
    if (Enhance) {
      Enhance.enhance(article, { load: loadLib, dark: isDark }).then(function () {
        if (location.hash) scrollToHash(); // diagrams/math may shift layout
      });
    }
  }

  function render() {
    if (stale) return;
    if (article) {
      applyLook();
      return;
    }
    var raw = getRawText();
    if (!raw.trim()) return;
    rawText = raw;

    original = Array.prototype.slice.call(document.body.childNodes);
    originalTitle = document.title;

    article = document.createElement("article");
    article.id = ROOT_ID;

    var bar = document.createElement("header");
    bar.className = "renderdotmd-filebar";
    if (Enhance) bar.appendChild(Enhance.icon("file"));
    var name = document.createElement("span");
    name.textContent = fileName();
    bar.appendChild(name);

    applyLook();
    document.body.replaceChildren(bar, article);
    fillArticle();

    var h1 = article.querySelector("h1");
    var heading = h1 ? h1.textContent.trim() : "";
    document.title = heading ? heading + " · " + fileName() : fileName();
  }

  /** Restore the browser's own plain-text view. */
  function showSource(userInitiated) {
    if (!article) return;
    document.body.replaceChildren.apply(document.body, original);
    document.documentElement.removeAttribute("data-renderdotmd");
    document.documentElement.removeAttribute("data-renderdotmd-width");
    document.title = originalTitle;
    article = null;
    original = null;
    rawText = "";
    forced = false;
    sourceMode = !!userInitiated;
  }

  function retheme() {
    if (!article) return;
    applyLook();
    if (Enhance) Enhance.retheme(article, loadLib, isDark());
  }

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || typeof msg.type !== "string" || sender.id !== chrome.runtime.id) return;
    if (msg.type === "renderdotmd:render") {
      if (stale) return sendResponse({ rendered: false, stale: true });
      forced = !isMarkdownDoc();
      sourceMode = false;
      render();
      sendResponse({ rendered: !!article });
    } else if (msg.type === "renderdotmd:source") {
      showSource(true);
      sendResponse({ rendered: false });
    } else if (msg.type === "renderdotmd:state") {
      sendResponse({ rendered: !!article, markdown: isMarkdownDoc(), stale: stale });
    }
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== "sync") return;
    var wasDark = isDark();
    Object.keys(DEFAULTS).forEach(function (k) {
      if (changes[k]) settings[k] = changes[k].newValue === undefined ? DEFAULTS[k] : changes[k].newValue;
    });
    if (changes.enabled) {
      if (!settings.enabled && article && !forced) showSource(false);
      else if (settings.enabled && !article && !sourceMode && isMarkdownDoc()) render();
    }
    if (article) {
      if (changes.remoteImages) fillArticle();
      else if (isDark() !== wasDark) retheme();
      else applyLook();
    }
  });

  window.addEventListener("hashchange", scrollToHash);

  darkQuery.addEventListener("change", function () {
    if (settings.theme === "auto") retheme();
  });

  chrome.storage.sync.get(DEFAULTS, function (items) {
    if (!chrome.runtime.lastError && items) settings = Object.assign({}, DEFAULTS, items);
    if (settings.enabled && isMarkdownDoc()) render();
  });
})();
