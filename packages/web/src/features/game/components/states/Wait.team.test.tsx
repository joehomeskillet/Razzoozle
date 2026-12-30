// Which team the phone marks. Real component and player store; the server is a
// fake socket.
import { EVENTS } from "@razzoozle/common/constants"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import {
  byLabel,
  cleanup,
  click,
  emitted,
  find,
  findAll,
  fire,
  hasText,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { team?: string }) =>
      opts?.team ? `${key} ${opts.team}` : key,
  }),
}))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { socketContextMock } = await import(
    "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
  )
  const context = socketContextMock.useSocket()
  Object.assign(context.socket, { id: "mia" })

  return { ...socketContextMock, useSocket: () => context }
})
const avatarPicker = vi.hoisted(() => vi.fn())
vi.mock("@razzoozle/web/features/game/components/join/AvatarPicker", () => ({
  default: () => {
    avatarPicker()
    return <div data-testid="avatar-picker" />
  },
}))

import Wait from "./Wait"

const marked = () =>
  findAll((p) => p["aria-pressed"] === true).map((p) => p["aria-label"])
const roster = (teamId?: string) =>
  fire(EVENTS.PLAYER.UPDATE_LEADERBOARD, {
    leaderboard: [
      { id: "noah", username: "Noah", connected: true, points: 0, streak: 0, teamId: "yellow" },
      { id: "mia", username: "Mia", connected: true, points: 0, streak: 0, teamId },
    ],
  })

const mount = (teamAssignment?: "self" | "auto", teamMode = true) => {
  setupDom()
  // Wait looks for the first avatar style; the DOM shim has no selectors.
  const create = document.createElement.bind(document)
  document.createElement = ((tag: string) =>
    Object.assign(create(tag), { querySelector: () => null })) as typeof create
  render(
    <Wait
      data={{
        text: "game:waitingForPlayers",
        teamMode,
        ...(teamAssignment ? { teamAssignment } : {}),
      }}
    />,
  )
}

beforeEach(() => usePlayerStore.getState().reset())
afterEach(cleanup)

it.each([false, true])("skips other avatars but reconciles our own and the team warning (teams %s)", (teams) => {
  usePlayerStore.getState().setPlayer({ username: "Mia", avatar: "old" })
  mount(undefined, teams)
  const others = Array.from({ length: 6 }, (_, i) => ({
    id: String(i), connected: true, teamId: i < 5 ? "yellow" : "red",
  }))
  const update = (avatar: string, own: string) => fire(EVENTS.PLAYER.UPDATE_LEADERBOARD, {
    leaderboard: [...others.map((p) => ({ ...p, avatar })), { id: "mia", avatar: own }],
  })
  update("first", "old")
  expect(hasText("game:teams.unbalanced")).toBe(teams)
  avatarPicker.mockClear()
  update("second", "old")
  expect(avatarPicker).not.toHaveBeenCalled()
  update("second", "new")
  expect(usePlayerStore.getState().player?.avatar).toBe("new")
  roster()
  expect(hasText("game:teams.unbalanced")).toBe(false)
})

it("follows the server when the host balances the teams", () => {
  mount()
  expect(marked()).toEqual([])

  click(byLabel("game:teams.red"))
  expect(emitted(EVENTS.PLAYER.SELECT_TEAM)).toEqual([{ teamId: "red" }])
  expect(marked()).toEqual(["game:teams.red"])

  roster("green")
  expect(marked()).toEqual(["game:teams.green"])

  roster()
  expect(marked()).toEqual([])
})

it("marks the team again after a reload, but not in another game", () => {
  usePlayerStore.getState().setPlayer({ username: "Mia", teamId: "blue" })
  mount()
  expect(marked()).toEqual(["game:teams.blue"])

  cleanup()
  usePlayerStore.getState().join("next-game")
  mount()
  expect(marked()).toEqual([])
})

it("names the assigned team and accepts no other choice when assignment is automatic", () => {
  usePlayerStore.getState().setPlayer({ username: "Mia", teamId: "red" })
  mount("auto")

  expect(marked()).toEqual([])
  expect(hasText("game:teams.pick")).toBe(false)
  expect(hasText("game:teams.assigned game:teams.red")).toBe(true)
  expect(emitted(EVENTS.PLAYER.SELECT_TEAM)).toEqual([])
  const label = find((node) => node.children === "game:teams.assigned game:teams.red")
  expect(label.className).toContain("text-field-ink")
})

it("names the team when flower or pyramid assigns it and team choice is off", () => {
  usePlayerStore.getState().setPlayer({ username: "Mia", teamId: "red" })
  setupDom()
  const create = document.createElement.bind(document)
  document.createElement = ((tag: string) =>
    Object.assign(create(tag), { querySelector: () => null })) as typeof create
  render(
    <Wait
      data={{
        text: "game:waitingForPlayers",
        teamMode: false,
        teamAssignment: "auto",
      }}
    />,
  )

  expect(marked()).toEqual([])
  expect(hasText("game:teams.pick")).toBe(false)
  expect(hasText("game:teams.assigned game:teams.red")).toBe(true)
})

it("offers the teams before the avatar, which fills a small phone", () => {
  mount()
  const order = findAll(
    (p) => p["aria-label"] === "game:teams.pick" || p["data-testid"] === "avatar-picker",
  ).map((p) => p["data-testid"] ?? "teams")

  expect(order).toEqual(["teams", "avatar-picker"])
})
