// Empty stand-in for GFM autolink literals. vite.config.ts points both autolink
// packages of remark-gfm here: their lookbehind RegExp is a syntax error in
// Safari before 16.4 and left the whole app blank. Tables, strikethrough and
// task lists stay, and so do [text](url) and <url> links.
const none = () => ({})

export {
  none as gfmAutolinkLiteral,
  none as gfmAutolinkLiteralFromMarkdown,
  none as gfmAutolinkLiteralHtml,
  none as gfmAutolinkLiteralToMarkdown,
}
