import { splitMath, type MathPart } from "@razzoozle/common/utils/mathText"
import type { AnchorHTMLAttributes, ReactNode } from "react"
import { Fragment, memo } from "react"
import ReactMarkdown, { type AllowElement, type ExtraProps } from "react-markdown"
import remarkGfm from "remark-gfm"
import { twMerge } from "@razzoozle/web/utils/twMerge"
import { RichText } from "./RichText"

/**
 * Restricted INLINE markdown renderer for question/answer text.
 *
 * Renders a small, safe subset of markdown — strong, em, del, a, code, br —
 * and DISALLOWS every block-level construct (headings, images, lists,
 * blockquotes, rules, code fences, tables). The root paragraph is mapped to a
 * Fragment so no block margins are introduced: the formatted text renders
 * inline within the surrounding heading/button typography.
 *
 * Links open in a new tab and stopPropagation so a link inside an answer
 * button doesn't trigger the button's onClick.
 */
const ALLOWED_ELEMENTS = ["strong", "em", "del", "a", "code", "br", "p", "span"]
const MARKDOWN_SYNTAX = /[\r\n\t\0*_~`[\]<>\\&]|^(?:[-+#=]|\d{1,9}[.)](?: |$))/u

type MarkdownCode = number | null
type TokenState = (code: MarkdownCode) => TokenState
type Parser = { data(key: string): unknown }

// Tokenize operators as text without rewriting source in code, links or formulas.
function literalOperator(
  this: { previous: MarkdownCode },
  effects: { enter(type: "data"): void; consume(code: MarkdownCode): void; exit(type: "data"): void },
  ok: TokenState,
  nok: TokenState,
): TokenState {
  const previous = this.previous
  return code => {
    const operand = (value: MarkdownCode) => value !== null && (code === 42
      ? value >= 48 && value <= 57
      : value >= 0 && /[\p{L}\p{N}]/u.test(String.fromCharCode(value)))
    if (!operand(previous)) return nok(code)
    effects.enter("data")
    effects.consume(code)
    return next => {
      if (!operand(next)) return nok(next)
      effects.exit("data")
      return ok(next)
    }
  }
}

// A leading sign or answer number is part of the answer, even beside inline formatting.
function inlineOnly(this: Parser) {
  const extensions = this.data("micromarkExtensions")
  if (Array.isArray(extensions)) extensions.push({
    disable: { null: [
      "blockQuote", "list", "headingAtx", "setextUnderline", "thematicBreak", "codeFenced", "codeIndented", "table",
    ] },
    text: { 42: { tokenize: literalOperator }, 126: { tokenize: literalOperator } }, // * and ~
  })
}

function editorLiteral(this: Parser) {
  const extensions = this.data("micromarkExtensions")
  if (Array.isArray(extensions)) extensions.push({ disable: { null: ["htmlFlow", "htmlText", "definition"] } })
}

type MarkdownParent = NonNullable<Parameters<AllowElement>[2]>
type MarkdownElement = NonNullable<ExtraProps["node"]>
type MarkdownChild = MarkdownElement["children"][number]

function protectMath(source: string, editor?: boolean, onFormula?: (index: number) => void, parts = splitMath(source)) {
  if (!parts.some(part => part.kind === "math")) return

  // Choose a marker absent from the source, including its entity and URL forms.
  const existing = source.replace(/&#(?:x0*e000|0*57344);|%ee%80%80/giu, "\uE000")
  let prefix = "\uE000"
  while (existing.includes(prefix)) prefix += "\uE000"
  const suffix = "\uE001"
  const marker = new RegExp(prefix + "(\\d+)" + suffix, "gu")
  const formulas: string[] = []
  const editorFormulas: { index: number; element: MarkdownElement }[] = []
  const markdown = parts.map(part => part.kind === "text"
    ? part.text
    : prefix + (formulas.push(part.raw) - 1) + suffix).join("")

  const restoreLiteral = (value: string) =>
    value.replace(marker, (placeholder, id: string) => formulas[Number(id)] ?? placeholder)
  const restoreLink = (value: string) =>
    value.replace(marker, (placeholder, id: string) =>
      formulas[Number(id)]?.replace(/\\([()])/gu, "$1") ?? placeholder)

  // Restore links and reference definitions before mdast-to-hast runs normalizeUri.
  type LinkNode = { type: string; url?: string; children?: LinkNode[] }
  function restoreUrls(node: LinkNode) {
    if (node.url) node.url = restoreLink(node.url)
    node.children?.forEach(restoreUrls)
  }

  function restore(parent: MarkdownParent, verbatim = false) {
    for (let index = parent.children.length - 1; index >= 0; index--) {
      const child = parent.children[index]!
      if (child.type === "element") {
        const { title } = child.properties
        if (typeof title === "string") child.properties.title = restoreLink(title)
        restore(child, verbatim || child.tagName === "code")
      } else if (child.type === "raw" || (child.type === "text" && verbatim)) {
        child.value = restoreLiteral(child.value)
      } else if (child.type === "text") {
        const pieces = child.value.split(marker)
        if (pieces.length === 1) continue
        const restored = pieces.flatMap<MarkdownChild>((piece, position) => {
          if (position % 2 === 0) return piece ? [{ type: "text", value: piece }] : []
          const raw = formulas[Number(piece)]
          if (raw === undefined) return [{ type: "text", value: prefix + piece + suffix }]
          const element: MarkdownElement = {
            type: "element",
            tagName: "span",
            properties: {},
            children: [{ type: "text", value: raw }],
          }
          if (editor) editorFormulas.push({ index: Number(piece), element })
          onFormula?.(Number(piece))
          return [element]
        })
        parent.children.splice(index, 1, ...restored)
      }
    }
  }

  const plugin = () => (tree: MarkdownParent) => {
    restore(tree)
    // Only rendered formulas have corresponding marks in the editor field.
    editorFormulas.sort((a, b) => a.index - b.index).forEach(({ element }, index) => {
      element.properties["data-formula"] = String(index)
    })
  }
  return { markdown, links: () => restoreUrls, plugin }
}

type MarkdownMathPart = MathPart | { kind: "literalMath"; raw: string }

/** Keep stored source intact wherever the preview treats TeX as Markdown syntax or code. */
export function splitMarkdownMath(source: string): MarkdownMathPart[] {
  const parts = splitMath(source)
  if (!/[`[<]/u.test(source)) return parts
  const rendered = new Set<number>()
  const math = protectMath(source, false, (index) => { rendered.add(index) }, parts)
  if (!math) return parts
  // ReactMarkdown's synchronous entry point runs the same parser and plugins as the preview.
  ReactMarkdown({ children: math.markdown, remarkPlugins: [remarkGfm, inlineOnly, math.links], rehypePlugins: [math.plugin] })
  let index = 0
  return parts.map(part => part.kind !== "math" || rendered.has(index++)
    ? part : { kind: "literalMath", raw: part.raw })
}

const InlineLink = ({
  children,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement>) => (
  <a
    {...props}
    target="_blank"
    rel="noopener noreferrer"
    onClick={(e) => e.stopPropagation()}
  >
    {children}
  </a>
)

interface Props {
  children: string
  className?: string
  editor?: boolean
  /** For editor fields with 16 px text: fractions as large as the text around them. */
  largeFractions?: boolean
}

const Markdown = ({ children, className, editor, largeFractions }: Props) => {
  // Plain single-line quiz labels render as escaped React text. Send anything
  // that could affect formatting to the existing restricted parser.
  if (children === children.trim() && !MARKDOWN_SYNTAX.test(children)) {
    return <span className={twMerge(className)}>{children}</span>
  }

  const math = children.includes("\\(") ? protectMath(children, editor) : undefined
  const source = math?.markdown ?? children
  const plugins = editor ? [remarkGfm, inlineOnly, editorLiteral] : [remarkGfm, inlineOnly]
  return (
    <span className={twMerge(className)}>
      <ReactMarkdown
        remarkPlugins={math ? [...plugins, math.links] : plugins}
        rehypePlugins={math && [math.plugin]}
        allowedElements={ALLOWED_ELEMENTS}
        unwrapDisallowed
        components={{
          // Render the root paragraph inline — no block-level margins.
          p: ({ children }: { children?: ReactNode }) => (
            <Fragment>{children}</Fragment>
          ),
          a: editor ? ({ children }) => children : InlineLink,
          span: ({ children, node }) => {
            if (typeof children !== "string") return children
            if (!editor) return <RichText text={children} />
            return (
              <span
                // KaTeX enlarges its text by a fifth, which would make the row higher.
                className={twMerge("pointer-events-auto", largeFractions && "text-sm")}
                data-formula={node?.properties["data-formula"]}
              >
                <RichText text={children} plainFallback largeFractions={largeFractions} />
              </span>
            )
          },
        }}
      >
        {editor ? source.replaceAll("\n", "&#10;") : source}
      </ReactMarkdown>
    </span>
  )
}

// Parsing is the expensive part of a question: skip it while the text is the same.
export default memo(Markdown)
