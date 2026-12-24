import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { act, Children, isValidElement, type ReactElement, type ReactNode } from "react"
import { afterEach, expect, it, vi } from "vitest"

import Configurations from "."
import { io, mount, reconnect, resetHarness } from "./testHarness"

const ui = vi.hoisted(() => ({
  headerActions: null as unknown,
  navigate: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("./testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("./testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("./testHarness")).toast }))
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => ui.navigate,
  useParams: () => ({ tab: "play" }),
}))
vi.mock("@razzoozle/web/features/manager/components/console/ConsoleShell", () => ({
  default: (props: { headerActions: unknown }) => {
    ui.headerActions = props.headerActions
    return null
  },
}))

afterEach(resetHarness)

it("ends the session, drops the signed-in connection and opens the login", async () => {
  const config = { quizz: [], results: [], submissions: [] } as ManagerConfig
  useManagerStore.setState({ token: "session", role: "admin", config })
  await mount(<Configurations data={config} />)

  const header = ui.headerActions as ReactElement<{ children: ReactNode }>
  const button = Children.toArray(header.props.children).find(
    (child): child is ReactElement<{ title?: string; onClick: () => void }> =>
      isValidElement<{ title?: string }>(child) && child.props.title === "manager:logout",
  )
  await act(async () => button?.props.onClick())

  expect(io.emit).toHaveBeenCalledWith(EVENTS.MANAGER.LOGOUT)
  expect(useManagerStore.getState()).toMatchObject({ token: null, role: null, config: null })
  expect(reconnect).toHaveBeenCalledOnce()
  expect(io.emit.mock.invocationCallOrder[0]).toBeLessThan(
    reconnect.mock.invocationCallOrder[0],
  )
  expect(ui.navigate).toHaveBeenCalledWith({ to: "/manager" })
})
