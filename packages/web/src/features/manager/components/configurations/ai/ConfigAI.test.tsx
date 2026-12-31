// AI tab action footer — Save button (a11y, disabled state, click triggers save).
//
// Node-env SSR render (no jsdom — see vitest.config.ts). The SETTINGS event
// for the AI settings is fired inside the render pass via the mocked
// useEvent so the form-mounts view (with the Save button) replaces the empty
// state without needing a real socket.

import { renderToStaticMarkup } from "react-dom/server"
import type { ReactNode } from "react"
import toast from "react-hot-toast"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { EVENTS } from "@razzoozle/common/constants"
import type { AISettingsPublic } from "@razzoozle/common/types/ai"

import ConfigAI from "./ConfigAI"

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useBlocker: () => ({ status: "idle" }),
}))

const state = vi.hoisted(() => ({
  emit: vi.fn(),
  register: vi.fn(() => () => undefined),
  initialSettings: null as AISettingsPublic | null,
  fired: false,
  onError: undefined as ((message: string) => void) | undefined,
}))

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom")
  return {
    ...actual,
    createPortal: (children: ReactNode) => children,
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key,
  }),
}))

vi.mock("react-hot-toast", () => ({
  default: { error: vi.fn(), success: vi.fn() },
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    socket: { emit: state.emit, on: vi.fn(), off: vi.fn() },
  }),
  useEvent: (event: string, callback: (payload: AISettingsPublic | string) => void) => {
    // Drive the SETTINGS event synchronously inside the render pass so the
    // form replaces the empty state without a real ws. Fire only once to
    // avoid the React-blessed "derive state during render" loop: the first
    // call sets state, the second render with the populated state skips the
    // fire (state.fired is true).
    if (
      event === EVENTS.AI.SETTINGS &&
      state.initialSettings &&
      !state.fired
    ) {
      state.fired = true
      callback(state.initialSettings)
    }
    if (event === EVENTS.AI.ERROR) {
      state.onError = callback
    }
  },
}))

vi.mock(
  "@razzoozle/web/features/manager/contexts/action-footer-host-context",
  () => ({
    useActionFooterHostOptional: () => ({
      target: {} as HTMLElement,
      register: state.register,
      registrationCount: 1,
      setTarget: vi.fn(),
      variant: "compact",
    }),
  }),
)

const baseSettings: AISettingsPublic = {
  text: {
    activeProvider: "off",
    providers: [
      {
        id: "openai",
        label: "OpenAI",
        kind: "openai-compatible",
        baseUrl: "https://api.openai.com/v1",
        model: "gpt-4o-mini",
        temperature: 0.7,
        keyConfigured: true,
      },
    ],
  },
  image: {
    activeProvider: "comfyui",
    providers: [
      {
        id: "comfyui",
        label: "ComfyUI",
        baseUrl: "http://localhost:8188",
        workflow: "default",
        resolution: 1024,
      },
    ],
  },
}

const renderAI = () => {
  state.emit.mockClear()
  state.register.mockClear()
  state.initialSettings = baseSettings
  const html = renderToStaticMarkup(<ConfigAI />)
  return html
}

const renderAIEmpty = () => {
  state.emit.mockClear()
  state.register.mockClear()
  state.initialSettings = null
  return renderToStaticMarkup(<ConfigAI />)
}

const saveButtonRegex =
  /<button[^>]*data-testid="config-ai-save-btn"[^>]*>[\s\S]*?<\/button>/
const extractSaveButton = (html: string) => saveButtonRegex.exec(html)?.[0]

describe("ConfigAI — Save button in action footer", () => {
  beforeEach(() => {
    state.emit.mockReset()
    state.register.mockReset().mockReturnValue(() => undefined)
    state.initialSettings = null
    state.fired = false
    state.onError = undefined
    vi.mocked(toast.error).mockClear()
  })

  it("renders a level-one page title before the SETTINGS event arrives", () => {
    const html = renderAIEmpty()
    expect(html).toMatch(/<h1\b[^>]*>manager:tabs\.ki<\/h1>/)
    expect(html).not.toContain('data-testid="config-ai-save-btn"')
  })

  it("translates settings save errors without displaying the server detail", () => {
    renderAI()
    state.onError?.("errors:ai.saveFailed: permission denied")
    expect(toast.error).toHaveBeenCalledWith("errors:ai.saveFailed")
  })

  it("renders a Save button using the existing ai.save i18n key", () => {
    const html = renderAI()
    const saveMatch = extractSaveButton(html)
    expect(saveMatch).toBeTruthy()
    expect(saveMatch).toContain("manager:ai.save")
  })

  it("disables the Save button when there are no pending changes", () => {
    const html = renderAI()
    const saveMatch = extractSaveButton(html)
    expect(saveMatch).toBeTruthy()
    expect(saveMatch).toContain('aria-disabled="true"')
    expect(saveMatch).not.toMatch(/\sdisabled(?:=|\s|>)/)
    expect(saveMatch).toContain("cursor-not-allowed")
  })

  it("keeps the Save button inside the action footer landmark", () => {
    const html = renderAI()
    const saveIdx = html.indexOf('data-testid="config-ai-save-btn"')
    const footerCompactIdx = html.indexOf('data-testid="action-footer-compact"')
    const groupLandmarkIdx = html.indexOf('role="group"')
    expect(saveIdx).toBeGreaterThan(-1)
    expect(footerCompactIdx).toBeGreaterThan(-1)
    expect(groupLandmarkIdx).toBeGreaterThan(-1)
    // Verify Save button comes after the action-footer-compact wrapper
    expect(saveIdx).toBeGreaterThan(footerCompactIdx)
  })

  it("Lehrperson ohne Anbieter: kein Knopf, der nichts bewirkt", () => {
    state.initialSettings = baseSettings
    const html = renderToStaticMarkup(<ConfigAI onConfigureProfile={() => {}} />)
    expect(html).toContain("manager:quizz.aiNeedsAdmin")
    expect(html).not.toContain("<button")
  })

  it("KI-Fenster: Felder gestapelt, ohne Abschnitt und zweiten Titel", () => {
    state.initialSettings = {
      ...baseSettings,
      text: { ...baseSettings.text, activeProvider: "openai" },
    }
    const html = renderToStaticMarkup(<ConfigAI onConfigureProfile={() => {}} />)
    expect(html).toContain('id="ai-quiz-topic"')
    expect(html).not.toContain("<section")
    expect(html).not.toContain("manager:ai.generate.quizTitle")
    expect(html).not.toContain("sm:grid-cols-")
  })

  it("KI-Seite: kein Zwischentitel über der gleichnamigen Zeile, keine Kachel um den Schlüssel", () => {
    state.initialSettings = {
      ...baseSettings,
      text: { ...baseSettings.text, activeProvider: "openai" },
    }
    const html = renderToStaticMarkup(<ConfigAI />)
    expect(html).toContain(">manager:ai.model</label>")
    expect(html).not.toContain("<h3")
    // The sunken SubGroup box; the footer tooltip uses the same surface.
    expect(html).not.toContain("bg-surface-2 p-3")
  })

  it.each([
    ["http://localhost:11434/v1", true],
    ["http://127.0.0.1:11434/v1", true],
    ["http://host.docker.internal:11434/v1", true],
    ["http://192.168.1.10/v1", false],
    ["http://model.local/v1", false],
    ["https://localhost@provider.invalid/v1", false],
    ["https://provider.invalid/v1", false],
  ])("uses the server's local host rule for the privacy notice: %s", (baseUrl, local) => {
    state.initialSettings = {
      ...baseSettings,
      text: {
        activeProvider: "local",
        providers: [{ ...baseSettings.text.providers[0], id: "local", baseUrl }],
      },
    }
    const html = renderToStaticMarkup(<ConfigAI />)
    if (local) {
      expect(html).toContain("Deine Eingaben verlassen den Server nicht.")
    } else {
      expect(html).toContain("an einen externen Dienst.")
      expect(html).not.toContain("Deine Eingaben verlassen den Server nicht.")
    }
  })

  it("avoids duplicate provider headings and duplicate quiz count numbers", () => {
    const html = renderAI()
    expect(html).not.toContain(">manager:ai.provider</h3>")
    expect(html).toContain(">manager:ai.provider</label>")
    const countSliderAt = html.indexOf('id="ai-quiz-count"')
    expect(countSliderAt).toBeGreaterThan(-1)
    const afterSlider = html.slice(countSliderAt, countSliderAt + 400)
    expect(afterSlider).not.toMatch(/<span[^>]*>\s*5\s*<\/span>/)
  })
})
