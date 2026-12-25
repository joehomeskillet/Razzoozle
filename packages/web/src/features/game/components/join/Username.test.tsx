import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

const { seed } = vi.hoisted(() => ({
  seed: {
    calls: 0,
    selectedStudentId: 7 as number | null,
  },
}))

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>()
  return {
    ...react,
    useState(initial: unknown) {
      const index = seed.calls
      seed.calls += 1
      // Username's own useState calls, in source order, before children render.
      if (index === 4) return react.useState(true)
      if (index === 5) {
        return react.useState([
          { studentId: 7, displayName: "Ada", alreadyJoined: false },
        ])
      }
      if (index === 6) return react.useState(seed.selectedStudentId)
      if (index === 8) return react.useState("Name oder PIN stimmen nicht")
      return react.useState(initial)
    },
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
  }),
}))

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => () => undefined,
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: () => undefined } }),
  useEvent: () => undefined,
}))

import Username from "./Username"

const renderJoin = () => {
  seed.calls = 0
  return renderToStaticMarkup(<Username />)
}

it("shows the pin error once inside the pin field", () => {
  seed.selectedStudentId = 7
  const html = renderJoin()
  expect(html.match(/role="alert"/g)).toHaveLength(1)
  expect(html).toContain('id="emoji-pin-error"')
  expect(html).toContain("text-field-ink")
  expect(html).not.toContain("bg-red-50")
})

it("keeps the join alert when the pin field is not mounted", () => {
  seed.selectedStudentId = null
  const html = renderJoin()
  expect(html).not.toContain('id="emoji-pin-error"')
  expect(html.match(/role="alert"/g)).toHaveLength(1)
  expect(html).toContain("Name oder PIN stimmen nicht")
})
