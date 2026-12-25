import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import type { ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import manager from "@razzoozle/web/locales/en/manager.json"
import PrintCredentialsDialog from "./PrintCredentialsDialog"
import PrintSheets from "./PrintSheets"
import PrintSummary from "./PrintSummary"

const { students, classroom } = vi.hoisted(() => {
  const classroom = { id: 1, name: "Class A" }
  const students = [
    { id: 1, displayName: "Ada Example", active: true, classes: [classroom] },
    { id: 2, displayName: "Lin Example", active: false, classes: [classroom] },
  ]
  return { students, classroom }
})

vi.mock("./useSchuelerManager", () => ({
  useSchuelerManager: () => ({ students }),
}))
vi.mock("../klassen/useClassManager", () => ({
  useClassManager: () => ({ classes: [classroom] }),
}))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: vi.fn() } }),
  useEvent: vi.fn(),
}))
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  createPortal: (children: ReactNode) => children,
}))

const i18n = createInstance()
await i18n.init({ lng: "en", resources: { en: { manager } }, interpolation: { escapeValue: false } })
const render = (node: ReactNode) =>
  renderToStaticMarkup(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>)
const pins = new Map([[1, { studentId: 1, pin: "🐱🕷️✈️🐶", labels: [] }]])

beforeEach(() => {
  vi.stubGlobal("document", { body: {} })
  vi.stubGlobal("window", { location: { origin: "https://example.test" } })
})

afterEach(() => vi.unstubAllGlobals())

describe("printed credentials", () => {
  it("defaults to the first class and only prepares sheets for active students", () => {
    const html = render(<PrintCredentialsDialog open onOpenChange={vi.fn()} />)
    expect(html).toContain("Ada Example")
    expect(html).not.toContain("Lin Example")
  })

  it.each([true, false])("prints four intact emoji from a batch PIN with Segmenter available: %s", (segmenter) => {
    if (!segmenter) vi.stubGlobal("Intl", Object.create(Intl, { Segmenter: { value: undefined } }))
    const html = render(
      <PrintSheets students={students.slice(0, 1)} pins={pins} className="Print class" loginUrl="https://example.test" />,
    )
    for (const emoji of ["🐱", "🕷️", "✈️", "🐶"]) {
      expect(html).toContain(`>${emoji}</span>`)
    }
    expect(html).toContain("Sign in with your PIN:")
    expect(html).toContain("Confidential — do not share.")
    expect(html).toContain("Login QR code: https://example.test")
    expect(html).toContain("Print class")
    expect(html).not.toContain(classroom.name)
  })

  it("prints the real status and a translated heading in the teacher summary", () => {
    const html = render(<PrintSummary students={students} pins={pins} className={classroom.name} />)
    expect(html).toContain("Student login codes")
    expect(html).toContain(">Active</td>")
    expect(html).toContain(">Deactivated</td>")
  })
})
