import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { DesignPreview } from "./DesignPreview"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

// What the two screens show is covered in the browser (designEditor.spec.ts).
describe("DesignPreview", () => {
  const html = renderToStaticMarkup(<DesignPreview draft={DEFAULT_THEME} playKey={0} />)

  it("shows the real waiting room and join page, each in a frame of its own size", () => {
    expect(html).toContain('src="/display/design"')
    expect(html).toContain('src="/party/design"')
    expect(html).toContain("width:1366px;height:768px")
    expect(html).toContain("width:390px;height:844px")
    expect(html).toContain("manager:design.stage")
    expect(html).toContain("manager:design.phone")
  })

  it("keeps both pictures out of reach", () => {
    expect(html.match(/inert=""/g)).toHaveLength(2)
    expect(html.match(/tabindex="-1"/gi)).toHaveLength(2)
  })
})
