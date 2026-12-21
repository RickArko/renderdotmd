/**
 * background.js — on-demand loader for the vendored renderers.
 *
 * A content script cannot inject extension files by itself, so it asks
 * here. Only the three fixed libraries below can be named, only into the
 * tab and frame that asked, and only into the extension's isolated world:
 * page scripts never see these globals. The worker sleeps until a page
 * actually contains math, code or a diagram.
 */
"use strict";

var LIBS = {
  katex: { css: ["vendor/katex/katex.css"], js: ["vendor/katex/katex.min.js"] },
  katexFonts: { js: ["vendor/katex/fonts.js"] },
  hljs: { js: ["vendor/hljs/highlight.min.js"] },
  mermaid: { js: ["vendor/mermaid/mermaid.min.js"] },
};

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || msg.type !== "renderdotmd:lib" || sender.id !== chrome.runtime.id || !sender.tab) return;
  if (!Object.prototype.hasOwnProperty.call(LIBS, msg.name)) return;
  var lib = LIBS[msg.name];
  var target = { tabId: sender.tab.id, frameIds: [sender.frameId || 0] };
  var jobs = [];
  if (lib.css) jobs.push(chrome.scripting.insertCSS({ target: target, files: lib.css }));
  if (lib.js) jobs.push(chrome.scripting.executeScript({ target: target, files: lib.js }));
  Promise.all(jobs).then(
    function () {
      sendResponse({ ok: true });
    },
    function (e) {
      sendResponse({ ok: false, error: String((e && e.message) || e) });
    }
  );
  return true; // async response
});
