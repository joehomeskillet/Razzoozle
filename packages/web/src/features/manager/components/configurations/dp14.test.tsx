import { EVENTS } from "@razzoozle/common/constants"
import { CircleStop } from "lucide-react"
import { act, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import RunningGamesSection from "../console/RunningGamesSection"
import ConfigLabels from "./labels/ConfigLabels"
import StudentList from "./schueler/StudentList"
import { mount, reply, resetHarness, sent } from "./testHarness"
import UserManagementRow from "./users/UserManagementRow"

const rows = vi.hoisted(() => [] as Array<{
  actions: Array<{ key: string; icon: unknown }>
  overflow?: ReactElement<{ actions?: Array<{ key: string; icon: unknown }> }>
}>)

const form = vi.hoisted(() => ({
  value: "",
  type: (_value: string) => {},
  create: () => {},
}))
vi.mock("@razzoozle/web/components/Input", () => ({
  default: (props: { value: string; onChange: (event: unknown) => void }) => {
    form.value = props.value
    form.type = (value) => props.onChange({ target: { value } })
    return null
  },
}))
vi.mock("@razzoozle/web/components/ui", () => ({
  ActionFooterCompact: ({ actions }: { actions: Array<{ key: string; onClick: () => void }> }) => {
    const create = actions.find((action) => action.key === "labels-create")
    if (create) form.create = create.onClick
    return null
  },
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({ default: () => null }))
vi.mock("./labels/EditLabelDialog", () => ({ default: () => null }))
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

  it("keeps the label name until the server lists the new label", async () => {
    await mount(<ConfigLabels />)
    await act(async () => form.type("Bio"))
    await act(async () => form.create())
    await reply(EVENTS.LABEL.ERROR, { message: "create_failed" })
    expect(form.value).toBe("Bio")

    await act(async () => form.create())
    expect(sent(EVENTS.LABEL.CREATE)).toEqual([{ name: "Bio" }, { name: "Bio" }])
    await reply(EVENTS.LABEL.DATA, { labels: [{ id: 1, name: "Art", color: "gray" }] })
    expect(form.value).toBe("Bio")
    await reply(EVENTS.LABEL.DATA, { labels: [{ id: 2, name: "Bio", color: "gray" }] })
    expect(form.value).toBe("")

    // An existing name is rejected, so its listed twin confirms nothing.
    await act(async () => form.type("Bio"))
    await act(async () => form.create())
    expect(form.value).toBe("Bio")
  })

  it("ends a running game with a stop symbol", async () => {
    await mount(<RunningGamesSection />)
    await reply(EVENTS.MANAGER.GAMES_DATA, [
      { gameId: "g1", inviteCode: "1234", subject: "Quiz", playerCount: 0, started: true, managerConnected: true },
    ])
    expect(rows.at(-1)?.actions.find((action) => action.key === "end")?.icon).toBe(CircleStop)
  })

  it.each([true, false])("keeps only reset inline and moves copy/toggle/delete into the overflow menu when active is %s", (active) => {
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
    const lastRow = rows.at(-1)
    expect(lastRow?.actions.map((action) => action.key)).toEqual(["reset"])
    const overflowActions = lastRow?.overflow?.props.actions ?? []
    expect(overflowActions.map((action) => action.key)).toEqual(["copy", "toggle", "delete"])
    const icon = overflowActions.find((action) => action.key === "toggle")?.icon
    expect((icon as { displayName?: string }).displayName).toBe("Power")
  })
})
