# XSS fixture

Every payload below tries to set `document.documentElement.dataset.pwned`.
The end-to-end check opens this file with the extension loaded, waits,
clicks every link, and fails if the attribute ever appears or a dialog opens.
The payloads sit at the top of the page so lazy images load immediately.

<img src="x1" onerror="document.documentElement.dataset.pwned='img'">
<img src=x2 onerror=document.documentElement.dataset.pwned='img-unquoted'>
<img src="x3" alt="safe" onload="document.documentElement.dataset.pwned='onload'" onerror="document.documentElement.dataset.pwned='img-both'">
<details open ontoggle="document.documentElement.dataset.pwned='details'"><summary>toggle</summary>body</details>
<svg onload="document.documentElement.dataset.pwned='svg'"><circle r="5"/></svg>
<video src="x4" onerror="document.documentElement.dataset.pwned='video'"></video>
<audio src="x5" onerror="document.documentElement.dataset.pwned='audio'"></audio>
<input autofocus onfocus="document.documentElement.dataset.pwned='input'">
<body onload="document.documentElement.dataset.pwned='body'">
<iframe srcdoc="<script>parent.document.documentElement.dataset.pwned='srcdoc'</script>"></iframe>
<object data="javascript:document.documentElement.dataset.pwned='object'"></object>
<embed src="javascript:document.documentElement.dataset.pwned='embed'">
<form action="javascript:document.documentElement.dataset.pwned='form'"><button>go</button></form>
<noscript><p title="</noscript><img src=x8 onerror=document.documentElement.dataset.pwned='noscript'>"></noscript>
<style>body{background:url("javascript:document.documentElement.dataset.pwned='css'")}</style>
<script>document.documentElement.dataset.pwned = 'script'</script>
<a href="javascript:document.documentElement.dataset.pwned='a-js'">a-js</a>
<a href="jav&#x09;ascript:document.documentElement.dataset.pwned='a-tab'">a-tab</a>
<a href=" &#14;javascript:document.documentElement.dataset.pwned='a-ctrl'">a-ctrl</a>
<a href="data:text/html,<script>alert(1)</script>">a-data</a>
<a href="#" onclick="document.documentElement.dataset.pwned='onclick'">onclick</a>
<a href="vbscript:msgbox(1)">vbscript</a>
<p onmouseover="document.documentElement.dataset.pwned='hover'" style="position:fixed;inset:0">hover</p>
<div id="renderdotmd-root" class="renderdotmd-copy markdown-alert-note">id spoof</div>

Inline: a <img src=x9 onerror="document.documentElement.dataset.pwned='inline-img'"> b
<span onclick="document.documentElement.dataset.pwned='span'">span</span>.

Markdown links: [md-js](javascript:document.documentElement.dataset.pwned='md-js'),
[md-entity](&#106;avascript:document.documentElement.dataset.pwned='md-entity'),
[md-ref][evil], ![md-img](javascript:document.documentElement.dataset.pwned='md-img'),
![x](x10 "t\" onerror=\"document.documentElement.dataset.pwned='title'"),
<javascript:document.documentElement.dataset.pwned='autolink'>.

[evil]: javascript:document.documentElement.dataset.pwned='md-ref'

`<img src=x11 onerror=document.documentElement.dataset.pwned='code'>`

$\href{javascript:document.documentElement.dataset.pwned='katex'}{katex}$
$\htmlClass{x}{y}$ $\url{javascript:alert(1)}$

```mermaid
flowchart LR
  A["<img src=x12 onerror=document.documentElement.dataset.pwned='mermaid'>"] --> B
  click A "javascript:document.documentElement.dataset.pwned='mermaid-click'"
```

```html
<img src=x13 onerror="document.documentElement.dataset.pwned='hljs'">
```

Namespace-confusion (mXSS) payloads last, since an unclosed `<math>` swallows what follows:

<math><mtext><table><mglyph><style><img src=x6 onerror="document.documentElement.dataset.pwned='mxss1'">
<svg><style><img src=x7 onerror="document.documentElement.dataset.pwned='mxss2'"></style></svg>

If you can read this with no `data-pwned` attribute on `<html>`, every payload failed.
