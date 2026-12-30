import {
  createDomDocument,
  type DomElement,
  flushAct,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import i18n from "@razzoozle/web/i18n"
import esCommon from "@razzoozle/web/locales/es/common.json"
import frErrors from "@razzoozle/web/locales/fr/errors.json"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import AnimatedErrorPage from "./AnimatedErrorPage"
import ErrorBoundary from "./ErrorBoundary"
import { type ErrorVariant, pickQuote } from "./errorQuotes"
import NotFound from "./NotFound"

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))

const NON_DE_LOCALES = ["en", "es", "fr", "it", "zh"] as const
const ALL_LOCALES = ["de", ...NON_DE_LOCALES] as const
const VARIANTS: ErrorVariant[] = ["notFound", "client", "server", "generic"]

const childrenOf = (node: unknown): unknown[] =>
  node && typeof node === "object" && "children" in node && Array.isArray(node.children)
    ? node.children
    : []

const walkElements = (node: unknown): DomElement[] => {
  if (!node || typeof node !== "object" || !("nodeType" in node) || node.nodeType !== 1) {
    return []
  }
  const el = node as DomElement
  return [el, ...childrenOf(el).flatMap(walkElements)]
}

const textOf = (node: unknown): string => {
  if (!node || typeof node !== "object") return ""
  if ("nodeType" in node && node.nodeType === 3 && "nodeValue" in node && typeof node.nodeValue === "string") {
    return node.nodeValue
  }
  const own =
    "textContent" in node && typeof node.textContent === "string" ? node.textContent : ""
  return own + childrenOf(node).map(textOf).join("")
}

const onClickOf = (el: DomElement): (() => void) | undefined => {
  const propsKey = Object.keys(el).find((key) => key.startsWith("__reactProps$"))
  if (!propsKey) return undefined
  const props = (el as unknown as Record<string, unknown>)[propsKey] as
    | { onClick?: () => void }
    | undefined
  return props?.onClick
}

beforeEach(() => {
  vi.stubGlobal("__APP_VERSION__", "test")
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it("hides quotes and uses common:home and common:expand in non-de locales when errors.json is missing", async () => {
  for (const lng of ALL_LOCALES) {
    i18n.removeResourceBundle(lng, "errors")
  }

  for (const lng of NON_DE_LOCALES) {
    await i18n.changeLanguage(lng)
    for (const variant of VARIANTS) {
      expect(pickQuote(variant)).toBeNull()
    }

    const html = renderToStaticMarkup(
      <AnimatedErrorPage
        variant="generic"
        title={i18n.t("common:networkError")}
        description={i18n.t("common:bootFailure")}
        detail="boom"
      />,
    )

    expect(html).toContain(`>${i18n.t("common:home")}<`)
    expect(html).toContain(i18n.t("common:expand"))
    expect(html).not.toContain("font-medium text-balance")
    expect(html).not.toContain("Technische Details")
    expect(html).not.toContain("Zurück zur Startseite")
    expect(html).not.toContain("Houston, wir haben ein kleines Problem.")
    expect(html).not.toContain("Etwas ist schiefgelaufen")
  }
})

const setupTestDom = () => {
  const doc = createDomDocument()
  const baseCreateElement = doc.createElement
  const createElementWithFocus = (tag: string) => {
    const el = baseCreateElement(tag)
    return Object.assign(el, { focus: vi.fn() })
  }
  const matchMedia = () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
  Object.assign(doc, {
    createElement: createElementWithFocus,
    createElementNS: (_ns: string, tag: string) => createElementWithFocus(tag),
  })
  Object.assign(doc.defaultView, { matchMedia })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("matchMedia", matchMedia)

  const mount = doc.createElement("div")
  doc.body.appendChild(mount)
  const root = createRoot(mount as unknown as Element)
  return { mount, root }
}

it("toggles detail label between common:expand and common:collapse", async () => {
  for (const lng of ALL_LOCALES) {
    i18n.removeResourceBundle(lng, "errors")
  }
  await i18n.changeLanguage("en")

  const { mount, root } = setupTestDom()

  try {
    await flushAct(() => {
      root.render(
        <AnimatedErrorPage
          variant="client"
          title="Bad Request"
          description="Something failed"
          detail="stack trace"
        />,
      )
    })

    const toggleButton = () =>
      walkElements(mount).find(
        (el) => el.tagName === "BUTTON" && el.getAttribute("aria-expanded") !== null,
      )

    expect(textOf(toggleButton())).toContain(i18n.t("common:expand"))
    expect(toggleButton()?.getAttribute("aria-expanded")).toBe("false")

    await flushAct(() => {
      onClickOf(toggleButton()!)?.()
    })

    expect(textOf(toggleButton())).toContain(i18n.t("common:collapse"))
    expect(toggleButton()?.getAttribute("aria-expanded")).toBe("true")
    expect(textOf(mount)).toContain("stack trace")
  } finally {
    await flushAct(() => {
      root.unmount()
    })
  }
})

it("hides quotes in fr when fr/errors.json is missing even if en/errors.json is loaded", async () => {
  for (const lng of ALL_LOCALES) {
    i18n.removeResourceBundle(lng, "errors")
  }
  await i18n.changeLanguage("en")
  await i18n.loadNamespaces(["errors"])
  await i18n.changeLanguage("fr")
  i18n.removeResourceBundle("fr", "errors")
  expect(i18n.hasResourceBundle("en", "errors")).toBe(true)
  expect(i18n.hasResourceBundle("fr", "errors")).toBe(false)

  for (const variant of VARIANTS) {
    expect(pickQuote(variant)).toBeNull()
  }

  const html = renderToStaticMarkup(
    <AnimatedErrorPage
      variant="notFound"
      title={i18n.t("common:networkError")}
      description={i18n.t("common:bootFailure")}
    />,
  )
  expect(html).not.toContain("font-medium text-balance")

  i18n.addResourceBundle("fr", "errors", frErrors)
  const loadedQuote = pickQuote("notFound")
  expect(frErrors.quotes.notFound).toContain(loadedQuote)
})

it("renders localized common fallbacks via ErrorBoundary when errors.json is not yet loaded", async () => {
  for (const lng of ALL_LOCALES) {
    i18n.removeResourceBundle(lng, "errors")
  }
  await i18n.changeLanguage("es")

  const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})
  const { mount, root } = setupTestDom()
  const ThrowOnRender = () => {
    throw new Error("render boom")
  }

  try {
    await flushAct(() => {
      root.render(
        <ErrorBoundary>
          <ThrowOnRender />
        </ErrorBoundary>,
      )
    })

    const rendered = textOf(mount)
    expect(rendered).toContain(esCommon.networkError)
    expect(rendered).toContain(esCommon.bootFailure)
    expect(rendered).toContain(esCommon.home)
    expect(rendered).not.toContain("Etwas ist schiefgelaufen")
    expect(rendered).not.toContain("Ein unerwarteter Fehler ist aufgetreten")
    expect(rendered).not.toContain("Zurück zur Startseite")
    // e2e/game-end.spec.ts recognises the page by this mark in every language.
    expect(walkElements(mount).filter((el) => el.getAttribute("data-testid") === "error-page")).toHaveLength(1)
  } finally {
    consoleSpy.mockRestore()
    await flushAct(() => {
      root.unmount()
    })
  }
})

it("resolves NotFound title and description via localized fallbacks when errors bundles are absent", async () => {
  for (const lng of ALL_LOCALES) {
    i18n.removeResourceBundle(lng, "errors")
  }

  for (const lng of NON_DE_LOCALES) {
    await i18n.changeLanguage(lng)
    expect(i18n.hasResourceBundle(lng, "common")).toBe(true)
    const html = renderToStaticMarkup(<NotFound />)

    expect(html).toContain(i18n.t("common:networkError"))
    expect(html).toContain(i18n.t("common:bootFailure"))
    expect(html).toContain(`>${i18n.t("common:home")}<`)
    expect(html).not.toContain("notFound.title")
    expect(html).not.toContain("notFound.description")
    expect(html).not.toContain("Etwas ist schiefgelaufen")
    expect(html).not.toContain("Zurück zur Startseite")
  }

  await i18n.changeLanguage("fr")
  await i18n.loadNamespaces(["errors"])
  const loadedHtml = renderToStaticMarkup(<NotFound />)
  expect(loadedHtml).toContain(frErrors.notFound.title)
  expect(loadedHtml).toContain(frErrors.notFound.description)
})

it("renders errors:back and a localized quote once errors.json is loaded", async () => {
  await i18n.changeLanguage("en")
  await i18n.loadNamespaces(["errors"])

  const quote = pickQuote("notFound")
  expect(typeof quote).toBe("string")
  expect(quote!.length).toBeGreaterThan(0)

  const html = renderToStaticMarkup(<AnimatedErrorPage variant="notFound" detail="missing" />)
  expect(html).toContain(`>${i18n.t("errors:back")}<`)
  expect(html).toContain(i18n.t("common:expand"))
})
