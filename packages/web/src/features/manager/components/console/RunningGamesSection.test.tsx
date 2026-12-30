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
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

const ui = vi.hoisted(() => ({
  end: undefined as undefined | (() => void),
  labelled: [] as string[],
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
          return deManager.runningGames.endConfirm.replace("{{name}}", name)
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
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))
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
vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  EmptyState: () => { ui.empty(); return null },
  ListRow: ({
    title,
    meta,
    actions,
  }: {
    title: string
    meta?: unknown
    actions: { key: string; showLabel?: boolean; onClick: () => void }[]
  }) => {
    ui.labelled = actions.filter(({ showLabel }) => showLabel).map(({ key }) => key)
    ui.end = actions.find(({ key }) => key === "end")?.onClick

    return (
      <div>
        <span>{title}</span>
        {meta as never}
      </div>
    )
  },
}))

import RunningGamesSection from "./RunningGamesSection"

afterEach(resetHarness)

type Node = { children?: Node[]; nodeValue?: string; textContent?: string }

const textOf = (node: Node): string =>
  [node.nodeValue ?? "", node.textContent ?? "", ...(node.children ?? []).map(textOf)].join(" ")

const endGame = async () => {
  await act(async () => ui.end?.())
  await act(async () => ui.confirm?.())
}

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

it("names both takeover and end actions", async () => {
  await mount(<RunningGamesSection />)
  await reply(EVENTS.MANAGER.GAMES_DATA, [{ gameId: "game-a", subject: "Quiz", inviteCode: "1" }])
  expect(ui.labelled).toEqual(["takeover", "end"])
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
  expect(ui.dialog?.description).toContain("bereits aufgelösten Fragen bleiben gespeichert")
  expect(ui.dialog?.description).toContain("die offene Frage nicht")
})

it("says a game has ended only once the server has confirmed it", async () => {
  await mount(<RunningGamesSection />)
  await reply(EVENTS.MANAGER.GAMES_DATA, [{ gameId: "game-a", subject: "Quiz", inviteCode: "1" }])

  await setConnected(false)
  await endGame()
  expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([])
  expect(toast.error).toHaveBeenLastCalledWith("errors:connection.offline", expect.anything())

  await setConnected(true)
  await endGame()
  expect(sent(EVENTS.MANAGER.END_GAME)).toEqual([{ gameId: "game-a" }])
  expect(toast.success).not.toHaveBeenCalled()

  const answer = io.emit.mock.calls.find(([event]) => event === EVENTS.MANAGER.END_GAME)?.[2]
  await act(async () => answer(null, true))
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:runningGames.ended")
})
