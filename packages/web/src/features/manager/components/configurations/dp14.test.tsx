import { EVENTS } from "@razzoozle/common/constants"
import { CircleStop } from "lucide-react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import RunningGamesSection from "../console/RunningGamesSection"
import StudentList from "./schueler/StudentList"
import { mount, reply, resetHarness } from "./testHarness"
import UserManagementRow from "./users/UserManagementRow"

const rows = vi.hoisted(() => [] as Array<{ actions: Array<{ key: string; icon: unknown }> }>)

vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () => (await import("./testHarness")).socketContext,
)
// The DOM shim cannot create SVG, and the header only holds the refresh icon.
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))
vi.mock("@razzoozle/web/features/game/stores/manager", () => ({ useManagerStore: () => ({}) }))
vi.mock("@razzoozle/web/features/manager/contexts/active-console-tab", () => ({
  useActiveConsoleTab: () => "running",
}))
vi.mock("@razzoozle/web/features/manager/contexts/select-console-tab", () => ({
  useSelectConsoleTab: () => vi.fn(),
}))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  EmptyState: () => null,
  ListRow: (props: (typeof rows)[number]) => {
    rows.push(props)
    return null
  },
}))

describe("console row actions", () => {
  afterEach(resetHarness)

  it("keeps only the code button beside the overflow menu of a student row", () => {
    const html = renderToStaticMarkup(
      <StudentList
        students={[{ id: 1, displayName: "Ada", classes: [] }]}
        classes={[]}
        onToggleActive={vi.fn()}
        onShowPin={vi.fn()}
        onDelete={vi.fn()}
        onRemoveFromClass={vi.fn()}
        onAddToClass={vi.fn()}
      />,
    )
    expect(html).toContain('aria-label="manager:schueler.showPin"')
    expect(html).toContain('aria-label="manager:quizz.moreActions"')
    expect(html).not.toContain('aria-label="manager:bulk.deactivate"')
    expect(html).not.toContain('aria-label="manager:schueler.deleteTitle"')
  })

  it("ends a running game with a stop symbol", async () => {
    await mount(<RunningGamesSection />)
    await reply(EVENTS.MANAGER.GAMES_DATA, [
      { gameId: "g1", inviteCode: "1234", subject: "Quiz", playerCount: 0, started: true, managerConnected: true },
    ])
    expect(rows.at(-1)?.actions.find((action) => action.key === "end")?.icon).toBe(CircleStop)
  })

  it.each([true, false])("toggles a user with the power symbol when active is %s", (active) => {
    rows.length = 0
    renderToStaticMarkup(
      <UserManagementRow
        user={{ id: 2, username: "ben", role: "user", active, created_at: "2026-01-01" }}
        isSelected={false}
        onToggleSelect={vi.fn()}
        isPending={false}
        busy={false}
        currentUsername="ada"
        onToggleActive={vi.fn()}
        onCopyUser={vi.fn()}
        onOpenResetPassword={vi.fn()}
        onOpenDelete={vi.fn()}
      />,
    )
    const icon = rows.at(-1)?.actions.find((action) => action.key === "toggle")?.icon
    expect((icon as { displayName?: string }).displayName).toBe("Power")
  })
})
