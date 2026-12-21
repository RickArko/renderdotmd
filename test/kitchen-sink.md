---
title: render.md kitchen sink
tags: [markdown, test, demo]
---

# render.md kitchen sink

Every feature the renderer supports, in one document. Open it with the
extension loaded (`bash scripts/try.sh`), and compare it against
[GitHub's rendering](https://github.com) if you like. Jump to
[math](#math), [diagrams](#diagrams) or the [footnotes](#footnotes)[^why].

[![badge](data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==)](#render-md-kitchen-sink)
Ship it :rocket: :sparkles:

## Text

Plain paragraph with **bold**, *italic*, ***both***, __bold__, _italic_,
~~strikethrough~~, `inline code`, <kbd>Ctrl</kbd>+<kbd>K</kbd>,
H<sub>2</sub>O, E = mc<sup>2</sup> and <mark>highlighted</mark> text.
snake_case_identifiers stay intact, and so do 2 * 3 * 4.
A line ending in two spaces  
breaks here, and one ending in a backslash\
breaks here too.

Bare links autolink: https://example.com/path_(with)_parens, www.example.com
and <mailto:hello@example.com>. A reference link: [CommonMark][cm], a
collapsed one: [GFM][], and a shortcut: [gfm].

Escapes: \*not italic\*, \_not either\_, \[not a link\], \$not math\$.

[cm]: https://commonmark.org "CommonMark spec"
[gfm]: https://github.github.com/gfm/

Setext heading
--------------

### Heading with `code` and a [link](#text)

#### Heading 4
##### Heading 5
###### Heading 6

## Lists

- Tight bullet item
- Item with nested list
  - Level 2
    - Level 3 with **bold**
      - Level 4
- Back to level 1

1. First
2. Second, with a 2-space child (still nests)
  - child bullet
3. Third
   1. Nested ordered
   2. Another

A paragraph ends that list, so the next one keeps its own start number:

7. A list that starts at seven
8. and continues

- Loose list item one

- Loose list item two, with a second paragraph

  Indented continuation paragraph.

  ```bash
  echo "code inside a list item"
  ```

### Task list

- [x] Parse nested lists
- [x] Render math and diagrams
- [ ] Take over the world
  - [ ] Nested task

## Blockquotes and alerts

> A blockquote with *emphasis*,
lazily continued on an unquoted line.
>
> > Nested quote.

> [!NOTE]
> Useful information users should know, even when skimming.

> [!TIP]
> Helpful advice for doing things better or more easily.

> [!IMPORTANT]
> Key information users need to know to achieve their goal.

> [!WARNING]
> Urgent info that needs immediate user attention to avoid problems.

> [!CAUTION]
> Advises about risks or negative outcomes of certain actions.

## Code

```js
// Syntax highlighting loads on demand (highlight.js, vendored).
export async function render(src, { theme = "auto" } = {}) {
  const html = RenderMd.render(src);
  return `<article data-theme="${theme}">${html}</article>`;
}
```

```python title="fib.py"
def fib(n: int) -> int:
    """Return the nth Fibonacci number."""
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a
```

```diff
- removed line
+ added line
```

~~~
Tilde fence, no language.
   Indentation is preserved.
~~~

    Indented code block (4 spaces).

## Tables

| Feature        | Status | Notes                    |
| :------------- | :----: | -----------------------: |
| Tables         |   ✅   | aligned left/center/right |
| `code \| pipe` |   ✅   | escaped pipe in a cell    |
| **Inline**     |   ✅   | [links](#tables) work     |
| Short row      |

## Math

Inline math: $e^{i\pi} + 1 = 0$, and with parens: \(a^2 + b^2 = c^2\).
Currency stays text: it costs $5, or $10 with tax.

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

\[
\mathbf{F} = m\mathbf{a} \qquad \nabla \cdot \mathbf{E} = \frac{\rho}{\varepsilon_0}
\]

```math
\begin{aligned}
  f(x) &= \sum_{n=0}^{\infty} \frac{f^{(n)}(a)}{n!}(x-a)^n \\
  \det A &= \begin{vmatrix} a & b \\ c & d \end{vmatrix} = ad - bc
\end{aligned}
```

A deliberate error renders in red, not as a crash: $\frac{1}{$.

## Diagrams

```mermaid
flowchart LR
  A[".md file"] --> B{Plain text?}
  B -- yes --> C[Parse + sanitize]
  B -- no --> D[Leave page alone]
  C --> E[Math / code / diagrams on demand]
```

```mermaid
sequenceDiagram
  participant B as Browser
  participant C as Content script
  participant W as Service worker
  B->>C: document_end on *.md
  C->>C: render + sanitize
  C->>W: need "mermaid"
  W-->>C: executeScript(vendor/mermaid)
  C->>B: SVG diagram
```

```mermaid
pie title Bundle size (KB)
  "parser + UI" : 60
  "KaTeX" : 640
  "highlight.js" : 135
  "Mermaid" : 2600
```

## Raw HTML

<details>
<summary>Click to expand</summary>

Markdown **inside** a `<details>` block works.

</details>

<p align="center">
  <img src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==" width="40" alt="centered">
</p>

<!-- This HTML comment is hidden. -->

## Security

None of these execute. They render as inert text or are removed:

<script>document.body.innerHTML = "pwned"</script>
<img src="x" onerror="document.body.innerHTML='pwned'">
<a href="javascript:alert(1)">javascript link</a>
[markdown javascript link](javascript:alert(1))
<iframe src="https://example.com"></iframe>

---

## Footnotes

Footnotes are collected at the end[^1], can be named[^named], and
can hold multiple paragraphs[^long].

[^1]: The first footnote.
[^named]: A named footnote with `code` and a [link](#footnotes).
[^why]: Because every renderer needs a stress test.
[^long]: First paragraph.

    Second paragraph of the same footnote.
