import { EVENTS } from "@razzoozle/common/constants"
import type { CatalogEntry } from "@razzoozle/common/types/catalog"
import {
  byLabel,
  choice,
  cleanup,
  click,
  find,
  findAll,
  fire,
  hasText,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { createInstance } from "i18next"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import deCommon from "@razzoozle/web/locales/de/common.json"
import deManager from "@razzoozle/web/locales/de/manager.json"
import deQuizz from "@razzoozle/web/locales/de/quizz.json"

import ConfigCatalog from "./ConfigCatalog"

const i18nInstance = createInstance()
await i18nInstance.init({
  lng: "de",
  fallbackLng: false,
  interpolation: { escapeValue: false },
  resources: {
    de: {
      common: deCommon,
      manager: deManager,
      quizz: deQuizz,
    },
  },
})

const alerts = vi.hoisted(() => [] as {
  open?: boolean
  title?: string
  confirmLabel?: string
}[])

vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      i18nInstance.t(key, options),
    i18n: { language: "de" },
  }),
}))

vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).socketContextMock,
)

vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (select: (state: { config: { klassenEnabled: boolean } }) => unknown) =>
    select({ config: { klassenEnabled: false } }),
}))

vi.mock(
  "@razzoozle/web/features/manager/components/configurations/labels/useLabelManager",
  () => ({ useLabelManager: () => ({ labels: [] }) }),
)

vi.mock("@razzoozle/web/components/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@razzoozle/web/components/ui")>()),
  ActionFooterCompact: ({
    actions,
  }: import("@razzoozle/web/components/ui").CompactIconBarProps) =>
    actions.map(({ key, label, onClick, testId }) => (
      <button
        key={key}
        type="button"
        aria-label={label}
        onClick={onClick}
        data-testid={testId}
      >
        {label}
      </button>
    )),
}))

vi.mock("@radix-ui/react-dialog", () => ({
  Root: ({ children }: { children: ReactNode }) => children,
  Portal: ({ children }: { children: ReactNode }) => children,
  Overlay: ({ className }: { className?: string }) => (
    <div data-overlay="true" className={className} />
  ),
  Content: ({
    children,
    className,
  }: {
    children: ReactNode
    className?: string
  }) => (
    <div role="dialog" data-dialog="true" className={className}>
      {children}
    </div>
  ),
  Title: ({ children, className }: { children: ReactNode; className?: string }) => (
    <h2 data-dialog-title="true" className={className}>
      {children}
    </h2>
  ),
}))

vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: (props: { open?: boolean; title?: string; confirmLabel?: string }) => {
    if (props.open) alerts.push(props)
    return null
  },
}))

vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor", () => ({
  default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}))

const { CATALOG } = EVENTS

const makeEntry = (overrides: Partial<CatalogEntry> = {}): CatalogEntry => ({
  id: "e1",
  addedAt: "2025-12-21T12:00:00",
  question: choice("Igel?"),
  tags: [],
  source: "manual",
  ...overrides,
})

beforeEach(() => {
  alerts.length = 0
  setupDom()
  render(<ConfigCatalog />)
})

afterEach(cleanup)

describe("ConfigCatalog", () => {
  it("zeigt den Bruch im Titel und in beiden zugänglichen Namen als Klartext", () => {
    fire(CATALOG.DATA, [makeEntry({ question: choice("Berechne \\(\\frac{3}{4}\\)") })])

    expect(hasText("Berechne 3/4")).toBe(true)
    expect(byLabel("«Berechne 3/4» auswählen")).toBeTruthy()
    expect(byLabel("«Berechne 3/4» bearbeiten")).toBeTruthy()
  })

  it("gesperrter Eintrag: Entfernen gesperrt mit Grund", () => {
    fire(CATALOG.DATA, [
      makeEntry({
        id: "locked",
        canEdit: false,
        question: choice("Fremde Frage?"),
      }),
    ])

    const removeButton = byLabel("Nur eigene Fragen lassen sich ändern.")
    expect(removeButton.disabled).toBe(true)
    expect(removeButton.title).toBe("Nur eigene Fragen lassen sich ändern.")
  })

  it("Bearbeiten nennt die Sache im Titel", () => {
    const editable = makeEntry({
      id: "igel",
      canEdit: true,
      question: choice("Igel?"),
    })
    fire(CATALOG.DATA, [editable])

    click(byLabel("Bearbeiten"), { currentTarget: null })
    const editTitle = find((p) => p["data-dialog-title"] === "true")
    expect(editTitle.children).toBe("Katalogfrage bearbeiten")

    click(byLabel("Abbrechen"), { currentTarget: null })

    click(find((p) => p["data-testid"] === "catalog-create-btn"), {
      currentTarget: null,
    })
    const createTitle = find((p) => p["data-dialog-title"] === "true")
    expect(createTitle.children).toBe("Neue Katalogfrage")
  })

  it("Fremde Frage ansehen: nur eine Schliessaktion", () => {
    fire(CATALOG.DATA, [
      makeEntry({ id: "locked", canEdit: false, question: choice("Fremde Frage?") }),
    ])

    click(byLabel("Ansehen"), { currentTarget: null })

    expect(findAll((p) => p["aria-label"] === "Schliessen" && p.type === "button")).toHaveLength(1)
    expect(hasText("Schliessen")).toBe(false)
    expect(hasText("Abbrechen")).toBe(false)
    expect(findAll((p) => p["aria-label"] === "Abbrechen")).toHaveLength(0)
  })

  it("shows the day label with formatDay", () => {
    const today = new Date().toISOString()
    fire(CATALOG.DATA, [
      makeEntry({ id: "today", addedAt: today, question: choice("Heute?") }),
      makeEntry({
        id: "old",
        addedAt: "2025-12-21T12:00:00",
        question: choice("Alt?"),
      }),
    ])

    expect(hasText("heute")).toBe(true)
    expect(hasText("21.12.2025")).toBe(true)
  })

  it("searches catalog entries with matchesWords", () => {
    fire(CATALOG.DATA, [
      makeEntry({
        id: "santis",
        question: choice("Wie hoch ist der Säntis?"),
        tags: ["Alpen"],
      }),
      makeEntry({
        id: "bed",
        question: choice("BED finden Kurs"),
        tags: ["Biologie"],
      }),
    ])

    const searchInput = find((p) => p.id === "catalog-search")

    perform(() => searchInput.onChange({ target: { value: "santis" } }))
    expect(findAll((p) => p["data-testid"] === "catalog-row-santis")).toHaveLength(1)
    expect(findAll((p) => p["data-testid"] === "catalog-row-bed")).toHaveLength(0)

    perform(() => searchInput.onChange({ target: { value: "bed-kurs" } }))
    expect(findAll((p) => p["data-testid"] === "catalog-row-bed")).toHaveLength(1)
    expect(findAll((p) => p["data-testid"] === "catalog-row-santis")).toHaveLength(0)

    perform(() => searchInput.onChange({ target: { value: "bed biologie" } }))
    expect(findAll((p) => p["data-testid"] === "catalog-row-bed")).toHaveLength(1)

    perform(() => searchInput.onChange({ target: { value: "bed xyz" } }))
    expect(findAll((p) => p["data-testid"] === "catalog-row-bed")).toHaveLength(0)
  })

  it("opens single delete confirmation with deleteTitle and Entfernen", () => {
    fire(CATALOG.DATA, [
      makeEntry({ id: "igel", canEdit: true, question: choice("Igel?") }),
    ])

    click(byLabel("Aus Katalog entfernen"), { currentTarget: null })

    expect(alerts.at(-1)).toMatchObject({
      open: true,
      title: "Frage aus dem Katalog entfernen?",
      confirmLabel: "Entfernen",
    })
  })
})
