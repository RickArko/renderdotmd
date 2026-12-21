/** parser.run.js — runs window.CASES against window.RenderMd.render. */
(function () {
  "use strict";
  var log = document.getElementById("log");
  var failed = 0;
  /** Ignore formatting newlines between tags; keep everything else exact. */
  function norm(html) {
    return html.replace(/>\s*\n\s*</g, "><").trim();
  }
  function line(text) {
    var pre = document.createElement("pre");
    pre.className = "fail";
    pre.textContent = text;
    log.appendChild(pre);
  }
  window.CASES.forEach(function (c) {
    var got;
    try {
      got = norm(window.RenderMd.render(c[1], c[3]));
    } catch (e) {
      got = "THREW " + (e && e.stack ? e.stack : e);
    }
    var want = norm(c[2]);
    if (got !== want) {
      failed++;
      line("FAIL " + c[0] + "\n  md:   " + JSON.stringify(c[1]) + "\n  want: " + want + "\n  got:  " + got);
    }
  });

  // Pathological inputs must stay fast (no quadratic blowups).
  var stress = [
    ["many brackets", new Array(20001).join("[")],
    ["many backticks", new Array(5001).join("` ")],
    ["many dollars", new Array(5001).join("$a ")],
    ["many asterisks", new Array(10001).join("*a ")],
    // Unclosed emphasis openers: was quadratic (~100 s for 1 MB of "*a ").
    ["unclosed emphasis, 1 MB", ["*a ", "**a ", "_a ", "__a ", "~~a ", "***a "].map(function (d) {
      return new Array(40001).join(d);
    }).join("")],
    ["deep quotes", new Array(3001).join(">") + " x"],
    ["deep lists", Array.from({ length: 300 }, function (_, i) { return new Array(i * 2 + 1).join(" ") + "- x"; }).join("\n")],
    ["big doc", new Array(2001).join("# H\n\nSome *text* with `code` and [a](b).\n\n- item\n- item\n\n")],
  ];
  stress.forEach(function (s) {
    var t0 = performance.now();
    try {
      window.RenderMd.render(s[1]);
    } catch (e) {
      failed++;
      line("FAIL stress " + s[0] + ": threw " + e);
      return;
    }
    var ms = performance.now() - t0;
    if (ms > 1500) {
      failed++;
      line("FAIL stress " + s[0] + ": " + Math.round(ms) + "ms");
    }
  });

  var total = window.CASES.length + stress.length;
  document.getElementById("result").textContent =
    failed ? "RESULT: FAIL " + failed + "/" + total : "RESULT: PASS " + total;
})();
