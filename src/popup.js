/**
 * popup.js — settings UI + per-tab render/source controls + paste preview.
 * Settings live in chrome.storage.sync: { enabled, theme, width, remoteImages }.
 */
(function () {
  "use strict";

  var DEFAULTS = { enabled: true, theme: "auto", width: "narrow", remoteImages: false };
  // Same files as the manifest's content script, injected on demand.
  var CORE_JS = ["src/markdown.js", "src/enhance.js", "src/content.js"];
  var CORE_CSS = ["src/styles.css"];
  var LIBS = {
    katex: { js: "../vendor/katex/katex.min.js", css: "../vendor/katex/katex.css" },
    katexFonts: { js: "../vendor/katex/fonts.js" },
    hljs: { js: "../vendor/hljs/highlight.min.js" },
    mermaid: { js: "../vendor/mermaid/mermaid.min.js" },
  };

  var els = {};
  ["status", "enabled", "theme", "width", "remoteImages", "renderBtn", "sourceBtn", "paste", "fileHint"].forEach(function (id) {
    els[id] = document.getElementById(id);
  });
  els.preview = document.querySelector(".preview");

  var darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
  var loaded = Object.create(null);

  function isDark() {
    var t = els.theme.value;
    return t === "dark" || (t !== "light" && darkQuery.matches);
  }

  function applyLook() {
    document.documentElement.setAttribute("data-renderdotmd", isDark() ? "dark" : "light");
  }

  function activeTab() {
    return new Promise(function (resolve) {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        resolve(tabs && tabs[0]);
      });
    });
  }

  function send(tab, type) {
    return new Promise(function (resolve) {
      if (!tab || tab.id == null) return resolve(null);
      chrome.tabs.sendMessage(tab.id, { type: type }, function (res) {
        resolve(chrome.runtime.lastError ? null : res);
      });
    });
  }

  function fileAccessAllowed() {
    return new Promise(function (resolve) {
      chrome.extension.isAllowedFileSchemeAccess(resolve);
    });
  }

  /**
   * Was this tab rendered by a content script that is now orphaned (the
   * extension was updated or reloaded since)? Its source is out of reach;
   * only a reload gets the page back to Markdown.
   */
  async function staleRender(tab) {
    try {
      var res = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: function () {
          return !!document.getElementById("renderdotmd-root") || document.documentElement.hasAttribute("data-renderdotmd");
        },
      });
      return !!(res && res[0] && res[0].result);
    } catch (e) {
      return false;
    }
  }

  var needsReload = false;

  /** Inject the renderer into a tab the manifest did not match. */
  async function ensureInjected(tab) {
    if (await send(tab, "renderdotmd:state")) return true;
    try {
      await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: CORE_CSS });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: CORE_JS });
      return true;
    } catch (e) {
      return false;
    }
  }

  async function refreshStatus() {
    var tab = await activeTab();
    var url = (tab && tab.url) || "";
    var isFile = /^file:/.test(url);
    if (!/^(https?|file):/.test(url)) {
      els.status.textContent = "Open a Markdown (.md) file to render it.";
      els.renderBtn.disabled = els.sourceBtn.disabled = true;
      return;
    }
    if (isFile && !(await fileAccessAllowed())) {
      els.status.textContent = "Local file access is off for render.md.";
      els.fileHint.hidden = false;
      return;
    }
    var state = await send(tab, "renderdotmd:state");
    if ((state && state.stale) || (!state && (await staleRender(tab)))) {
      needsReload = true;
      els.status.textContent = "render.md was updated. Reload this tab to render it again.";
      els.renderBtn.textContent = "Reload tab";
      els.sourceBtn.disabled = true;
      return;
    }
    if (!state) {
      els.status.textContent = "Not a Markdown file. “Render this page” treats its text as Markdown.";
      els.sourceBtn.disabled = true;
      return;
    }
    els.sourceBtn.disabled = !state.rendered;
    els.status.textContent = state.rendered
      ? "Rendering this page as Markdown."
      : state.markdown
        ? "Markdown file — showing source."
        : "Not a Markdown file. “Render this page” treats its text as Markdown.";
  }

  function load() {
    chrome.storage.sync.get(DEFAULTS, function (items) {
      items = items || DEFAULTS;
      els.enabled.checked = items.enabled !== false;
      els.theme.value = items.theme || "auto";
      els.width.value = items.width || "narrow";
      els.remoteImages.checked = items.remoteImages === true;
      applyLook();
    });
  }

  function save() {
    chrome.storage.sync.set({
      enabled: els.enabled.checked,
      theme: els.theme.value,
      width: els.width.value,
      remoteImages: els.remoteImages.checked,
    });
  }

  els.enabled.addEventListener("change", function () {
    save();
    setTimeout(refreshStatus, 50);
  });
  els.theme.addEventListener("change", function () {
    save();
    applyLook();
    updatePreview();
  });
  els.width.addEventListener("change", save);
  els.remoteImages.addEventListener("change", function () {
    save();
    updatePreview();
  });

  els.renderBtn.addEventListener("click", async function () {
    var tab = await activeTab();
    if (tab && needsReload) {
      chrome.tabs.reload(tab.id);
    } else if (tab && (await ensureInjected(tab))) {
      var res = await send(tab, "renderdotmd:render");
      if (res && res.stale) chrome.tabs.reload(tab.id);
    }
    window.close();
  });

  els.sourceBtn.addEventListener("click", async function () {
    await send(await activeTab(), "renderdotmd:source");
    window.close();
  });

  // ---- paste preview: same parser + enhancers as the page ------------------

  function loadLib(name) {
    if (!loaded[name]) {
      loaded[name] = new Promise(function (resolve, reject) {
        var lib = LIBS[name];
        if (lib.css) {
          var link = document.createElement("link");
          link.rel = "stylesheet";
          link.href = lib.css;
          document.head.appendChild(link);
        }
        var s = document.createElement("script");
        s.src = lib.js;
        s.onload = resolve;
        s.onerror = function () {
          delete loaded[name];
          reject(new Error("could not load " + name));
        };
        document.head.appendChild(s);
      });
    }
    return loaded[name];
  }

  var timer = 0;
  function updatePreview() {
    var md = els.paste.value;
    els.preview.replaceChildren(window.RenderMd.renderFragment(md, document, { remoteImages: els.remoteImages.checked }));
    if (md.trim() && window.RenderMdEnhance) {
      window.RenderMdEnhance.enhance(els.preview, { load: loadLib, dark: isDark, anchors: false, copy: false });
    }
  }
  els.paste.addEventListener("input", function () {
    clearTimeout(timer);
    timer = setTimeout(updatePreview, 150);
  });

  load();
  refreshStatus();
})();
