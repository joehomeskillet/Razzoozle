import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { ParticipantCapSetting } from "./ParticipantCapSetting"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
  }),
}))

describe("ParticipantCapSetting Component (Issue #477 / SDD #477)", () => {
  it("compact variant renders select presets (AF06 footer)", () => {
    const html = renderToStaticMarkup(
      <ParticipantCapSetting
        value={50}
        onChange={vi.fn()}
        testIdPrefix="select-quizz-"
      />,
    )
    expect(html).toContain('data-variant="compact"')
    expect(html).toContain('data-testid="select-quizz-participant-cap-select"')
    expect(html).toContain("25")
    expect(html).toContain("200")
  })
})
