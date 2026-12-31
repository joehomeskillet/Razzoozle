import { EVENTS } from "@razzoozle/common/constants"
import {
  io,
  mount,
  reply,
  resetHarness,
  sent,
  setConnected,
  toast,
} from "@razzoozle/web/features/manager/components/configurations/testHarness"
import deManager from "@razzoozle/web/locales/de/manager.json"
import type { WorkspaceDetailProps, WorkspaceListProps, WorkspaceSplitProps } from "./workspace"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

const ui = vi.hoisted(() => ({
  end: undefined as undefined | (() => void),
  detail: undefined as WorkspaceDetailProps | undefined,
  role: "admin",
  navigate: vi.fn(),
  setGameId: vi.fn(),
  setInviteCode: vi.fn(),
  confirm: undefined as undefined | (() => void),
  dialog: null as null | { open: boolean; title: string; description: string; confirmLabel: string },
  empty: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).socketContext,
)
vi.mock("react-i18next", async () => {
  const harness = await import("@razzoozle/web/features/manager/components/configurations/testHarness")
  const baseT = harness.i18n.useTranslation().t
  return {
    useTranslation: () => ({
      t: (key: string | string[], options?: Record<string, unknown>) => {
        if (key === "manager:runningGames.since") {
          const time = typeof options?.time === "string" ? options.time : ""
          return deManager.runningGames.since.replace("{{time}}", time)
        }
        if (key === "manager:runningGames.endTitle") return deManager.runningGames.endTitle
        if (key === "manager:runningGames.endConfirm") {
          const name = typeof options?.name === "string" ? options.name : ""
          return deManager.runningGames.endConfirm.replace("{{name}}", name).replace("{{pin}}", String(options?.pin))
        }
        return baseT(key, options as { count?: number; index?: number; message?: string })
      },
      i18n: { language: "de", resolvedLanguage: "de" },
    }),
  }
})
vi.mock("react-hot-toast", async () => ({
  default: (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).toast,
}))
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => ui.navigate }))
vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: () => ({ role: ui.role, setGameId: ui.setGameId, setInviteCode: ui.setInviteCode }),
}))
vi.mock("@razzoozle/web/features/manager/contexts/select-console-tab", () => ({
  useSelectConsoleTab: () => vi.fn(),
}))
vi.mock("@razzoozle/web/features/manager/contexts/active-console-tab", () => ({
  useActiveConsoleTab: () => "running",
}))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({
    open,
    title,
    description,
    confirmLabel,
    onConfirm,
  }: {
    open: boolean
    title: string
    description: string
    confirmLabel: string
    onConfirm: () => void
  }) => {
    ui.confirm = onConfirm
    ui.dialog = { open, title, description, confirmLabel }

    return null
  },
}))
vi.mock("./workspace", async importOriginal => {
  const actual = await importOriginal<typeof import("./workspace")>()
  return {
    ...actual,
    EmptyState: () => { ui.empty(); return null },
    WorkspaceSplit: ({ children, detail }: WorkspaceSplitProps) => <>{children(vi.fn())}{detail}</>,
    WorkspaceList: ({ children }: WorkspaceListProps) => children,
    WorkspaceDetail: (props: WorkspaceDetailProps) => {
      ui.detail = props
      ui.end = () => props.danger?.onClick(document.createElement("button"))
      return <actual.WorkspaceDetail {...props} />
    },
  }
})

import RunningGamesSection from "./RunningGamesSection"

afterEach(async () => {
  ui.role = "admin"
  await resetHarness()
})

type Node = { children?: Node[]; nodeValue?: string; textContent?: string }

const textOf = (node: Node): string =>
  [node.nodeValue ?? "", node.textContent ?? "", ...(node.children ?? []).map(textOf)].join(" ")

const endGame = async () => {
  await act(async () => ui.end?.())
  await act(async () => ui.confirm?.())
}

it("neither requests nor shows games before the admin gate passes", async () => {
  ui.role = "user"
  const container = await mount(<RunningGamesSection />)
  await reply(EVENTS.MANAGER.GAMES_DATA, [first])
  expect(sent(EVENTS.MANAGER.LIST_GAMES)).toEqual([])
  expect(container.children).toHaveLength(0)
})

it("requests the running games once and shows empty only after a reply", async () => {
  ui.empty.mockClear()
  const container = await mount(<RunningGamesSection />)
  expect(sent(EVENTS.MANAGER.LIST_GAMES)).toHaveLength(1)
  expect(ui.empty).not.toHaveBeenCalled()
  expect(container.children).toContainEqual(expect.objectContaining({
    children: expect.arrayContaining([expect.objectContaining({ tagName: "P", textContent: "common:loading" })]),
  }))
  await reply(EVENTS.MANAGER.GAMES_DATA, [])
  expect(ui.empty).toHaveBeenCalledOnce()
})

it.each([true, false, undefined])("resumes only on explicit action and marks only known ownership (own=%s)", async own => {
  const container = await mount(<RunningGamesSection />)
  await reply(EVENTS.MANAGER.GAMES_DATA, [{ ...first, own }])
  expect(ui.detail?.primary?.label).toBe("manager:runningGames.takeOver")
  expect(ui.detail?.danger?.label).toBe("manager:runningGames.end")
  const text = textOf(container as unknown as Node)
  expect(text.includes("manager:runningGames.own")).toBe(own === true)
  expect(text).not.toContain("manager:runningGames.startedAt")
  expect(ui.navigate).not.toHaveBeenCalled()
  expect(ui.setGameId).not.toHaveBeenCalled()
  expect(ui.setInviteCode).not.toHaveBeenCalled()
  ui.detail?.primary?.onClick(document.createElement("button"))
  expect(ui.setGameId).toHaveBeenCalledExactlyOnceWith(first.gameId)
  expect(ui.setInviteCode).toHaveBeenCalledExactlyOnceWith(first.inviteCode)
  expect(ui.navigate).toHaveBeenCalledExactlyOnceWith({ to: "/party/manager/$gameId", params: { gameId: first.gameId } })
})

it("seit nutzt createdAt in Millisekunden", async () => {
  const previousTz = process.env.TZ
  process.env.TZ = "Europe/Zurich"
  try {
    const container = await mount(<RunningGamesSection />)
    await reply(EVENTS.MANAGER.GAMES_DATA, [
      {
        gameId: "game-a",
        subject: "Geografie",
        inviteCode: "123456",
        playerCount: 5,
        started: true,
        managerConnected: true,
        createdAt: 1_798_584_300_000,
      },
    ])
    expect(textOf(container as unknown as Node)).toContain("seit 23:45")
  } finally {
    if (previousTz === undefined) delete process.env.TZ
    else process.env.TZ = previousTz
  }
})

it("Beenden fragt mit endTitle und sagt, was gespeichert bleibt und was nicht", async () => {
  await mount(<RunningGamesSection />)
  await reply(EVENTS.MANAGER.GAMES_DATA, [
    {
      gameId: "game-a",
      subject: "Geografie",
      inviteCode: "123456",
      playerCount: 3,
      started: true,
      managerConnected: true,
      createdAt: 1_798_584_300_000,
    },
  ])

  await act(async () => ui.end?.())
  expect(ui.dialog?.open).toBe(true)
  expect(ui.dialog?.title).toBe(deManager.runningGames.endTitle)
  expect(ui.dialog?.description).toContain("Geografie")
  expect(ui.dialog?.description).toContain("123 456")
  expect(ui.dialog?.description).toContain("bereits aufgelösten Fragen bleiben gespeichert")
  expect(ui.dialog?.description).toContain("die offene Frage nicht")
})

const first = { gameId: "game-a", subject: "Quiz", inviteCode: "123456", playerCount: 2, started: true, managerConnected: false }
const second = { ...first, gameId: "game-b", inviteCode: "654321" }

it("closes the confirmation when its game disappears, even with an identical title", async () => {
  const container = await mount(<RunningGamesSection />)
  await reply(EVENTS.MANAGER.GAMES_DATA, [first])
  await act(async () => ui.end?.())
  expect(ui.dialog?.open).toBe(true)
  await reply(EVENTS.MANAGER.GAMES_DATA, [second])
  expect(textOf(container as unknown as Node)).toContain("654 321")
  expect(ui.dialog?.open).toBe(false)
  await act(async () => ui.confirm?.())
  expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([])
})

it("discards a pending confirmation across a disconnect and requests the list again", async () => {
  const container = await mount(<RunningGamesSection />)
  await reply(EVENTS.MANAGER.GAMES_DATA, [first])
  await act(async () => ui.end?.())
  await setConnected(false)
  expect(ui.dialog?.open).toBe(false)
  expect(textOf(container as unknown as Node)).toContain("errors:connection.offline")
  await setConnected(true)
  expect(sent(EVENTS.MANAGER.LIST_GAMES)).toHaveLength(2)
  await reply(EVENTS.MANAGER.GAMES_DATA, [second])
  expect(ui.dialog?.open).toBe(false)
  expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([])
})

it.each(["timeout", "refusal", "disconnect"])("never retries an unconfirmed end after %s", async failure => {
  await mount(<RunningGamesSection />)
  await reply(EVENTS.MANAGER.GAMES_DATA, [first, second])
  await endGame()
  const answer = io.emit.mock.calls.find(([event]) => event === EVENTS.MANAGER.END_GAME)?.[2]
  if (failure === "disconnect") await setConnected(false)
  await act(async () => answer(failure === "refusal" ? null : new Error(failure), false))
  await setConnected(true)
  await reply(EVENTS.MANAGER.GAMES_DATA, [second, first])
  expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([{ gameId: first.gameId }])
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledOnce()
})

it("says a game has ended only once the server has confirmed it", async () => {
  await mount(<RunningGamesSection />)
  await reply(EVENTS.MANAGER.GAMES_DATA, [first])

  await act(async () => ui.end?.())
  // The connection can drop before React has rendered the disconnect.
  io.connected = false
  await act(async () => ui.confirm?.())
  expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([])
  expect(toast.error).toHaveBeenLastCalledWith("errors:connection.offline", expect.anything())

  await setConnected(true)
  await reply(EVENTS.MANAGER.GAMES_DATA, [first])
  await endGame()
  expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([{ gameId: "game-a" }])
  expect(toast.success).not.toHaveBeenCalled()

  const answer = io.emit.mock.calls.find(([event]) => event === EVENTS.MANAGER.END_GAME)?.[2]
  await act(async () => answer(null, true))
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:runningGames.ended")
  expect(sent(EVENTS.MANAGER.LIST_GAMES)).toHaveLength(3)
})
