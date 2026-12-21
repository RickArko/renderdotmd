/**
 * parser.cases.js — golden cases for src/markdown.js.
 * Each case: [name, markdown, expected sanitized HTML]. Newlines between
 * block tags are ignored by the runner; everything else is exact.
 */
window.CASES = [
  // --- headings -----------------------------------------------------------
  ["atx heading", "# Hello World", '<h1 id="hello-world">Hello World</h1>'],
  ["atx closing hashes", "## Title ##", '<h2 id="title">Title</h2>'],
  ["atx keeps C#", "### C#", '<h3 id="c">C#</h3>'],
  ["hashtag is not a heading", "#hashtag", "<p>#hashtag</p>"],
  ["setext h1", "Title\n=====", '<h1 id="title">Title</h1>'],
  ["setext h2", "Sub\n---", '<h2 id="sub">Sub</h2>'],
  ["duplicate slugs", "# A\n# A\n# A", '<h1 id="a">A</h1><h1 id="a-1">A</h1><h1 id="a-2">A</h1>'],
  ["unicode slug", "# Café déjà vu", '<h1 id="café-déjà-vu">Café déjà vu</h1>'],
  ["slug strips punctuation", "## What's new? (v2)", '<h2 id="whats-new-v2">What\'s new? (v2)</h2>'],
  ["reserved slug prefix", "# renderdotmd root", '<h1 id="user-renderdotmd-root">renderdotmd root</h1>'],

  // --- paragraphs + breaks --------------------------------------------------
  ["soft break", "a\nb", "<p>a\nb</p>"],
  ["hard break: two spaces", "a  \nb", "<p>a<br>\nb</p>"],
  ["hard break: backslash", "a\\\nb", "<p>a<br>\nb</p>"],
  ["indented continuation is not code", "a\n    b", "<p>a\nb</p>"],

  // --- emphasis --------------------------------------------------------------
  ["bold + italic", "**b** *i* __b__ _i_", "<p><strong>b</strong> <em>i</em> <strong>b</strong> <em>i</em></p>"],
  ["bold-italic", "***x***", "<p><em><strong>x</strong></em></p>"],
  ["nested emphasis", "**bold *it* bold**", "<p><strong>bold <em>it</em> bold</strong></p>"],
  ["intraword underscore", "snake_case_name and _it_", "<p>snake_case_name and <em>it</em></p>"],
  ["spaced asterisks are literal", "2 * 3 * 4", "<p>2 * 3 * 4</p>"],
  ["strikethrough", "~~gone~~ and ~one~", "<p><del>gone</del> and <del>one</del></p>"],
  ["emphasis never touches URLs", "[x](https://e.com/a_b_c_d) _y_", '<p><a href="https://e.com/a_b_c_d">x</a> <em>y</em></p>'],
  ["escaped emphasis", "\\*not\\* \\_em\\_", "<p>*not* _em_</p>"],

  // --- code ---------------------------------------------------------------------
  ["code span", "use `a*b*c`", "<p>use <code>a*b*c</code></p>"],
  ["double backtick span", "`` a ` b ``", "<p><code>a ` b</code></p>"],
  ["code span escapes html", "`<b>`", "<p><code>&lt;b&gt;</code></p>"],
  ["unmatched backtick", "a ` b", "<p>a ` b</p>"],
  ["fenced code with lang", "```js\nlet a = 1 < 2;\n```", '<pre><code class="language-js">let a = 1 &lt; 2;</code></pre>'],
  ["fence info string extras", '```python title="x.py"\nprint(1)\n```', '<pre><code class="language-python">print(1)</code></pre>'],
  ["tilde fence", "~~~\nraw\n~~~", "<pre><code>raw</code></pre>"],
  ["longer closing fence", "````\na\n```\nb\n`````", "<pre><code>a\n```\nb</code></pre>"],
  ["indented code", "    x = 1\n    y = 2", "<pre><code>x = 1\ny = 2</code></pre>"],
  ["unclosed fence runs to end", "```\nabc", "<pre><code>abc</code></pre>"],

  // --- links + images ---------------------------------------------------------
  ["inline link with title", '[a](http://x.com "T")', '<p><a href="http://x.com" title="T">a</a></p>'],
  ["link with parens in url", "[w](https://en.wikipedia.org/wiki/Foo_(bar))", '<p><a href="https://en.wikipedia.org/wiki/Foo_(bar)">w</a></p>'],
  ["angle-bracket destination", "[a](<my file.md>)", '<p><a href="my file.md">a</a></p>'],
  ["percent-encoded relative link", "[a](my%20file.md)", '<p><a href="my%20file.md">a</a></p>'],
  ["reference link", "[a][r]\n\n[r]: https://r.com 'Ref'", '<p><a href="https://r.com" title="Ref">a</a></p>'],
  ["collapsed + shortcut refs", "[Foo][] and [foo]\n\n[FOO]: /f", '<p><a href="/f">Foo</a> and <a href="/f">foo</a></p>'],
  ["undefined ref stays text", "[nope] and [x][nope]", "<p>[nope] and [x][nope]</p>"],
  ["image", '![alt *t*](a.png "T")', '<p><img src="a.png" alt="alt t" title="T" loading="lazy" decoding="async"></p>'],
  ["badge link (image in link)", "[![b](https://i/b.svg)](https://x)", '<p><a href="https://x"><img src="https://i/b.svg" alt="b" loading="lazy" decoding="async"></a></p>'],
  ["autolink", "<https://a.com/x?y=1&z=2>", '<p><a href="https://a.com/x?y=1&amp;z=2">https://a.com/x?y=1&amp;z=2</a></p>'],
  ["email autolink", "<me@example.com>", '<p><a href="mailto:me@example.com">me@example.com</a></p>'],
  ["bare url", "see https://example.com/path.", '<p>see <a href="https://example.com/path">https://example.com/path</a>.</p>'],
  ["bare www url", "www.example.com", '<p><a href="http://www.example.com">www.example.com</a></p>'],
  ["bare url balanced paren", "(see https://x.com/a_(b))", '<p>(see <a href="https://x.com/a_(b)">https://x.com/a_(b)</a>)</p>'],
  ["url in bold", "**https://x.com**", '<p><strong><a href="https://x.com">https://x.com</a></strong></p>'],
  ["no autolink inside link text", "[https://a.com](https://b.com)", '<p><a href="https://b.com">https://a.com</a></p>'],

  // --- lists ---------------------------------------------------------------------
  ["tight bullet list", "- a\n- b", "<ul><li>a</li><li>b</li></ul>"],
  ["loose list", "- a\n\n- b", "<ul><li><p>a</p></li><li><p>b</p></li></ul>"],
  ["nested 3 levels", "- a\n  - b\n    - c\n- d", "<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>"],
  ["ordered start", "3. x\n4. y", '<ol start="3"><li>x</li><li>y</li></ol>'],
  ["ordered with 2-space child", "1. a\n  - b\n2. c", "<ol><li>a<ul><li>b</li></ul></li><li>c</li></ol>"],
  ["ordered with 3-space child", "1. a\n   - b\n2. c", "<ol><li>a<ul><li>b</li></ul></li><li>c</li></ol>"],
  ["list item continuation", "- a\n  more\n- b", "<ul><li>a\nmore</li><li>b</li></ul>"],
  ["lazy continuation", "- a\nlazy\n- b", "<ul><li>a\nlazy</li><li>b</li></ul>"],
  ["code inside list", "- a\n\n  ```\n  x\n  ```", "<ul><li><p>a</p><pre><code>x</code></pre></li></ul>"],
  ["task list", "- [ ] todo\n- [x] done", '<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" disabled=""> todo</li><li class="task-list-item"><input type="checkbox" disabled="" checked=""> done</li></ul>'],
  ["change of bullet starts new list", "- a\n+ b", "<ul><li>a</li></ul><ul><li>b</li></ul>"],
  ["list interrupts paragraph", "text\n- a", "<p>text</p><ul><li>a</li></ul>"],
  ["number mid-sentence doesn't start list", "in\n2024. we", "<p>in\n2024. we</p>"],
  ["hr is not a list", "* * *", "<hr>"],

  // --- blockquotes + alerts --------------------------------------------------------
  ["blockquote", "> a\n> b", "<blockquote><p>a\nb</p></blockquote>"],
  ["blockquote lazy line", "> a\nb", "<blockquote><p>a\nb</p></blockquote>"],
  ["nested blockquote", "> a\n>> b", "<blockquote><p>a</p><blockquote><p>b</p></blockquote></blockquote>"],
  ["alert", "> [!WARNING]\n> Careful", '<div class="markdown-alert markdown-alert-warning"><p class="markdown-alert-title">Warning</p><p>Careful</p></div>'],

  // --- tables ----------------------------------------------------------------------
  [
    "table with alignment",
    "| a | b | c |\n|:--|:-:|--:|\n| 1 | 2 | 3 |",
    '<table><thead><tr><th align="left">a</th><th align="center">b</th><th align="right">c</th></tr></thead><tbody><tr><td align="left">1</td><td align="center">2</td><td align="right">3</td></tr></tbody></table>',
  ],
  ["table without outer pipes", "a | b\n--|--\n1 | 2", "<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>"],
  ["table pads + escaped pipe", "| a | b |\n|---|---|\n| `x\\|y` |", "<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td><code>x|y</code></td><td></td></tr></tbody></table>"],
  ["mismatched delimiter is not a table", "a | b\n---", '<h2 id="a--b">a | b</h2>'],

  // --- math --------------------------------------------------------------------------
  ["inline math", "Euler: $e^{i\\pi}+1=0$.", '<p>Euler: <span class="math math-inline">e^{i\\pi}+1=0</span>.</p>'],
  ["currency is not math", "costs $5 and $10", "<p>costs $5 and $10</p>"],
  ["escaped dollar", "\\$x\\$", "<p>$x$</p>"],
  ["display math block", "$$\n\\int_0^1 x\\,dx\n$$", '<div class="math math-display">\\int_0^1 x\\,dx</div>'],
  ["single-line display", "$$ a^2 $$", '<div class="math math-display"> a^2 </div>'],
  ["paren math", "\\(a<b\\)", '<p><span class="math math-inline">a&lt;b</span></p>'],
  ["bracket math", "\\[\nx^2\n\\]", '<div class="math math-display">x^2</div>'],
  ["escaped brackets stay text", "\\[1\\]", "<p>[1]</p>"],
  ["math fence", "```math\na+b\n```", '<div class="math math-display">a+b</div>'],
  ["math protects underscores", "$a_1 + b_2$", '<p><span class="math math-inline">a_1 + b_2</span></p>'],

  // --- mermaid ---------------------------------------------------------------------
  ["mermaid fence", "```mermaid\ngraph TD; A-->B\n```", '<pre><code class="language-mermaid">graph TD; A--&gt;B</code></pre>'],

  // --- footnotes -----------------------------------------------------------------------
  [
    "footnote",
    "Hi[^1].\n\n[^1]: Note *here*.",
    '<p>Hi<sup class="footnote-ref"><a href="#fn-1" id="fnref-1">1</a></sup>.</p><section class="footnotes"><ol><li id="fn-1"><p>Note <em>here</em>. <a href="#fnref-1" class="footnote-backref" title="Back to reference">↩︎</a></p></li></ol></section>',
  ],
  ["undefined footnote stays text", "x[^nope]", "<p>x[^nope]</p>"],

  // --- front matter ---------------------------------------------------------------------
  [
    "yaml front matter",
    "---\ntitle: Hi\n---\n# Doc",
    '<details class="frontmatter"><summary>Front matter</summary><pre><code class="language-yaml">title: Hi</code></pre></details><h1 id="doc">Doc</h1>',
  ],
  ["leading hr is not front matter", "---\nplain text\n---", "<hr><h2 id=\"plain-text\">plain text</h2>"],

  // --- html ----------------------------------------------------------------------------
  ["details block", "<details>\n<summary>More</summary>\n\nHidden *md*\n\n</details>", "<details><summary>More</summary><p>Hidden <em>md</em></p></details>"],
  ["centered README header", '<p align="center">\n  <img src="logo.png" width="120">\n</p>', '<p align="center"><img src="logo.png" width="120" loading="lazy" decoding="async"></p>'],
  ["inline kbd + sup", "Press <kbd>Ctrl</kbd>+<kbd>C</kbd> x<sup>2</sup>", "<p>Press <kbd>Ctrl</kbd>+<kbd>C</kbd> x<sup>2</sup></p>"],
  ["html comment hidden", "<!-- hidden -->\nvisible <!-- also -->", "<p>visible </p>"],
  ["emoji shortcode", "Ship it :rocket: :notanemoji:", "<p>Ship it 🚀 :notanemoji:</p>"],

  // --- security ---------------------------------------------------------------------------
  ["script stripped", "<script>alert(1)</script>\n\nok", "<p>ok</p>"],
  ["inline script stripped", "a <script>alert(1)</script> b", "<p>a  b</p>"],
  ["event handler stripped", '<img src="x.png" onerror="alert(1)">', '<img src="x.png" loading="lazy" decoding="async">'],
  ["javascript: link dropped", "[x](javascript:alert(1))", "<p>x</p>"],
  ["obfuscated javascript: dropped", "[x](java\tscript:alert(1))", "<p>[x](java\tscript:alert(1))</p>"],
  ["entity javascript: in raw html", '<a href="&#106;avascript:alert(1)">x</a>', "<p><a>x</a></p>"],
  ["entity-encoded javascript: link dropped", "[x](&#106;avascript:alert(1)) [y](java&#x73;cript&colon;alert(1))", "<p>x y</p>"],
  ["entities decoded in destination", "[a](/q?x=1&amp;y=2 \"T &amp; U\")", '<p><a href="/q?x=1&amp;y=2" title="T &amp; U">a</a></p>'],
  ["data: html image dropped", "![x](data:text/html;base64,PHNjcmlwdD4=)", "<p>x</p>"],
  ["data: png image allowed", "![x](data:image/png;base64,iVBORw0KGgo=)", '<p><img src="data:image/png;base64,iVBORw0KGgo=" alt="x" loading="lazy" decoding="async"></p>'],
  ["style attribute stripped", '<span style="color:red" class="evil math">t</span>', '<p><span class="math">t</span></p>'],
  ["iframe dropped", '<iframe src="https://evil"></iframe>', ""],
  ["unclosed noscript keeps the rest", '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>\n\nafter', '<p></p><p></p><p>after</p>'],
  ["unclosed form keeps the rest", '<form action="javascript:alert(1)"><button>go</button>\n\nafter', "go\n<p>after</p>"],
  ["svg dropped", "<svg><script>alert(1)</script></svg>", "<p></p>"],
  // The HTML parser breaks <img> out of foreign content; it survives as a
  // plain HTML image with its handler stripped.
  ["mxss style-in-svg", "<svg><style><img src=x onerror=alert(1)></style></svg>", '<p><img src="x" loading="lazy" decoding="async"></p>'],
  ["math-namespace confusion", "<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>", "<p><table></table></p>"],
  ["form controls dropped, text kept", '<input type="text" value="x"><textarea>t</textarea>', "<p>t</p>"],
  ["reserved ids stripped", '<a id="renderdotmd-root" name="renderdotmd-x" href="#a">x</a>', '<p><a href="#a">x</a></p>'],
  ["unknown tag unwrapped", "<blink>hi</blink>", "<p>hi</p>"],
  ["placeholder chars in input", "a\u0000b\u0001c", "<p>a\uFFFDb\uFFFDc</p>"],
];
