import type { Player } from "@razzoozle/common/types/game"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { TEAMS } from "@razzoozle/common/constants"
import { teamArt } from "@razzoozle/web/features/characters/art/team"
import Room from "./Room"

const stage = vi.hoisted(() => ({ characters: "full", large: false }))
vi.mock("@razzoozle/web/features/characters/useCharacters", () => ({
  useCharacters: (place: string) => place === "lobby" ? stage.characters : "wrong place",
}))
vi.mock("@razzoozle/web/features/game/hooks/useMedia", () => ({
  useMedia: (query: string) => query.startsWith("not all") ? !stage.large : stage.large && query.startsWith("(min-"),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useEvent: () => {},
  useSocket: () => ({ socket: { emit: vi.fn() } }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

// Server rendering reads the store's initial snapshot, so supply the live draft.
vi.mock("@razzoozle/web/features/theme/store", async (original) => {
  const { useThemeStore: store } = await original<typeof import("@razzoozle/web/features/theme/store")>()
  return { useThemeStore: Object.assign(() => store.getState(), store) }
})

vi.mock("@razzoozle/web/features/game/stores/manager", async (importOriginal) => {
  const { useManagerStore: store } = await importOriginal<
    typeof import("@razzoozle/web/features/game/stores/manager")
  >()
  return {
    useManagerStore: Object.assign(
      (select = (state: ReturnType<typeof store.getState>) => state) =>
        select(store.getState()),
      store,
    ),
  }
})

vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({ tween: () => ({}) }),
}))

vi.mock("@razzoozle/web/hooks/useOnClickOutside", () => ({
  useOnClickOutside: vi.fn(),
}))

vi.mock("@razzoozle/web/components/QRCode", () => ({
  default: ({ size, value }: { size: number; value: string }) => (
    <div data-testid="qr-code" data-size={size} data-value={value} />
  ),
}))

const WAITING_TEXT_KEY = "game:waitingForPlayers"

const makePlayer = (index: number): Player => ({
  id: `player-${index}`,
  clientId: `client-${index}`,
  username: `Kid ${index}`,
  points: 0,
  streak: 0,
  connected: true,
})

const renderRoom = (data: Partial<ComponentProps<typeof Room>["data"]> = {}) =>
  renderToStaticMarkup(
    <Room data={{ text: WAITING_TEXT_KEY, inviteCode: "123456", ...data }} />,
  )

describe("Room lobby layout and waiting state (AG-02)", () => {
  beforeEach(() => {
    useManagerStore.getState().reset()
    Object.assign(stage, { characters: "full", large: false })
  })

  afterEach(() => {
    useManagerStore.getState().reset()
    useThemeStore.getState().setTheme(DEFAULT_THEME)
  })

  it("replaces both eyes with the school name or uploaded logo", () => {
    expect(renderRoom().split('class="pupil"')).toHaveLength(3)
    const school = { ...DEFAULT_THEME, appTitle: "  Schule West  " }
    useThemeStore.getState().setTheme(school)
    expect(renderRoom()).toContain(">Schule West<")
    expect(renderRoom()).not.toContain('class="pupil"')
    useThemeStore.getState().setTheme({ ...school, logo: "/media/school.svg" })
    const html = renderRoom()
    expect(html).toContain('src="/media/school.svg"')
    expect(html).toContain('alt="Schule West"')
    expect(html).not.toContain('class="pupil"')
  })

  it.each([null, "/theme/razzoozle-logo.svg"])(
    "uses the bundled wordmark for the default name and logo %s",
    (logo) => {
      useThemeStore.getState().setTheme({ ...DEFAULT_THEME, appTitle: "  rAzZoOzLe  ", logo })
      expect(renderRoom().split('class="pupil"')).toHaveLength(3)
    },
  )

  it("shows waiting headline and count 0 when no players have joined", () => {
    const html = renderRoom()

    expect(html).toContain(WAITING_TEXT_KEY)
    expect(html).toContain("game:playersJoined0")
  })

  it("hides waiting headline and shows joined count from store snapshot", () => {
    useManagerStore.getState().setPlayers([
      makePlayer(1),
      makePlayer(2),
      makePlayer(3),
    ])

    const html = renderRoom()

    expect(html).not.toContain(WAITING_TEXT_KEY)
    expect(html).toContain("game:playersJoined3")
  })

  it("opens in the waiting state when the room emptied before it was shown", () => {
    useManagerStore.getState().setPlayers([makePlayer(1), makePlayer(2)])
    useManagerStore.getState().setTotalPlayers(0)

    const html = renderRoom()

    expect(html).toContain("game:playersJoined0")
    expect(html).toContain(WAITING_TEXT_KEY)
    expect(html).not.toContain("roster-card-")
  })

  it("opens the QR dialog from a named native button", () => {
    const html = renderRoom()
    const trigger = /<button[^>]*aria-haspopup="dialog"[^>]*>/.exec(html)?.[0]

    expect(trigger).toContain('type="button"')
    expect(trigger).toContain('aria-label="game:enlargeQr"')
  })

  it("renders the joined-player counter before the QR code container", () => {
    const html = renderRoom()
    const counterIndex = html.indexOf("game:playersJoined")
    const qrIndex = html.indexOf('data-testid="qr-code"')

    expect(counterIndex).toBeGreaterThan(-1)
    expect(qrIndex).toBeGreaterThan(-1)
    expect(counterIndex).toBeLessThan(qrIndex)
  })

  it("pairs the PIN card with its own ink and the counter with that of the scene", () => {
    const html = renderRoom()
    expect(html.match(/<div class="[^"]*bg-surface text-field-ink[^"]*">/g) ?? []).toHaveLength(1)
    const counter = /<p data-testid="player-count" class="([^"]*)">game:playersJoined0</.exec(html)?.[1]
    expect(counter).toContain("text-game-fg")
    expect(counter).not.toContain("bg-")
  })

  it("groups the 6-digit PIN visually into 3+3 while keeping exact textContent", () => {
    const html = renderRoom()
    const match = /data-testid="game-pin"[^>]*>([\s\S]*?)<\/p>/.exec(html)
    expect(match?.[1]).toContain("<span>123</span>")
    expect(match?.[1]).toContain('<span class="ml-[0.22em]">456</span>')
    expect(match?.[1].replace(/<[^>]+>/g, "")).toBe("123456")
  })

  it("shows four team count chips only when players have team assignments", () => {
    expect(renderRoom()).not.toContain('data-testid="team-roster-counts"')

    useManagerStore.getState().setPlayers([
      { ...makePlayer(1), teamId: "red" },
      { ...makePlayer(2), teamId: "red" },
      { ...makePlayer(3), teamId: "blue" },
    ])
    const html = renderRoom()
    expect(html).toContain('data-testid="team-roster-counts"')
    expect(html).toContain("game:teams.red: 2")
    expect(html).toContain("game:teams.blue: 1")
    expect(html).toContain("game:teams.green: 0")
    expect(html).toContain("game:teams.yellow: 0")
  })

  it.each([
    [2, ["red", "blue"]],
    [3, ["red", "blue", "green"]],
    [4, ["red", "blue", "green", "yellow"]],
  ] as const)("counts only the %i teams of the game", (teamCount, teams) => {
    useManagerStore.getState().setPlayers([{ ...makePlayer(1), teamId: "red" }])
    const html = renderRoom({ teamCount })
    expect([...html.matchAll(/game:teams\.(\w+): \d/g)].map(([, team]) => team)).toEqual(teams)
  })

  it("puts the animals before the team counts of a large stage", () => {
    const animals = () => [...renderRoom().replaceAll("&#x27;", "'").matchAll(/<img src="([^"]*)" alt=""/g)].flatMap(([, src]) => TEAMS.filter((team) => teamArt[team] === src))
    stage.large = true
    useManagerStore.getState().setPlayers([makePlayer(1)])
    expect(animals()).toEqual([])
    useManagerStore.getState().setPlayers([{ ...makePlayer(1), teamId: "red" }])
    expect(animals()).toEqual(TEAMS)
    stage.characters = "off"
    expect(animals()).toEqual([])
    Object.assign(stage, { characters: "still", large: false })
    expect(animals()).toEqual([])
  })
})
