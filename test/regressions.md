# Regressions

Fixture for bugs found in review. Open it with the extension loaded (see
CLAUDE.md); `scripts/try.sh test/regressions.md` does that.

## Exports

A heading id is also a window global. Unprefixed, `id="exports"` made the
vendored KaTeX bundle export itself onto the heading, and no math rendered:
$e^{i\pi} + 1 = 0$ and $\sum_{k=1}^{n} k = \frac{n(n+1)}{2}$.

## Module

$$
\int_0^1 x^2\,dx = \tfrac{1}{3}
$$

## define

Put it in a <script> tag. Set the <title> element. Everything after these
mentions must still render.

## Remote images

A remote image is not loaded until you allow it: ![remote logo](https://images.example/logo.png)

A local image always loads: ![local icon](../icons/icon16.png)

## Footnotes

A footnote reference[^1] and link text that mentions one: [see [^1]](#footnotes).
Its alt text too: ![alt [^1]](../icons/icon16.png)

[^1]: The only footnote. Its ↩ link must point at the reference above.

## Highlighting and diagrams

```js
const a = "<img src=x onerror=alert(1)>"; // escaped, never parsed
```

```mermaid
sequenceDiagram
  Alice->>Bob: Hello <b>Bob</b>
  Bob-->>Alice: Hi
```

```mermaid
graph LR
  A["<img src=x onerror=alert(1)> label"] --> B[Done]
```
