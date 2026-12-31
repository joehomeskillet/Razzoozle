import { randomUUID } from "node:crypto"
import {
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test"
import { io, type Socket } from "socket.io-client"
import deManager from "../../packages/web/src/locales/de/manager.json" with { type: "json" }
import {
  ensureExperienceModesEnabled,
  ensureTeamModeEnabled,
  setTeamModeAuto,
} from "./flower-battle"

type Viewport = { width: number; height: number }
type EndScreen = "full" | "top3" | "private"
type ExperienceMode = "classic" | "pyramid_climb" | "deep_sea_escape" | "flower_battle"

export const playerViewports = [
  { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2 },
  { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 },
  { viewport: { width: 440, height: 956 }, deviceScaleFactor: 3 },
] as const

export interface LiveGame {
  host: Page
  pin: string
  title: string
  playerContexts: BrowserContext[]
  finalAdvanceSent: boolean
  cleanup(): Promise<void>
}

interface ManagerConfig {
  quizz: Array<{ id: string; subject: string }>
  results: Array<{ id: string; subject: string }>
}

function demoEnvironment() {
  const { E2E_BASE_URL, E2E_USER, E2E_PW } = process.env
  if (!E2E_BASE_URL || !E2E_USER || !E2E_PW) {
    throw new Error("E2E_BASE_URL, E2E_USER and E2E_PW are required")
  }
  return { baseURL: E2E_BASE_URL, username: E2E_USER, password: E2E_PW }
}

async function signIn(baseURL: string, username: string, password: string) {
  let status: number | undefined
  try {
    const response = await fetch(new URL("/api/login", baseURL), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
      signal: AbortSignal.timeout(15_000),
    })
    status = response.status
    if (!response.ok) throw new Error("Login rejected")
    const session = await response.json()
    if (!session.token) throw new Error("Missing session token")
    return session
  } catch {
    throw new Error(
      `Live-game manager login failed (HTTP ${status ?? "unavailable"})`,
    )
  }
}

async function login(
  host: Page,
  baseURL: string,
  username: string,
  password: string,
) {
  const session = await signIn(baseURL, username, password)
  await host.addInitScript(
    ({ origin, session }) => {
      if (window.location.origin !== origin) return
      localStorage.setItem("i18nextLng", "de")
      sessionStorage.setItem("razzoozle_auth_state", session)
    },
    { origin: new URL(baseURL).origin, session: JSON.stringify(session) },
  )
  return session.token as string
}

function socketReply<T>(
  socket: Socket,
  success: string,
  send: () => void,
  error = "manager:errorMessage",
): Promise<T> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      socket.off(success, onSuccess)
      socket.off(error, onError)
      socket.off("manager:unauthorized", onError)
    }
    const onSuccess = (value: T) => {
      cleanup()
      resolve(value)
    }
    const onError = (reason: unknown) => {
      cleanup()
      reject(
        new Error(`Server rejected the request for ${success}: ${String(reason)}`),
      )
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error(`No server reply for ${success}`))
    }, 10_000)
    socket.once(success, onSuccess)
    socket.once(error, onError)
    socket.once("manager:unauthorized", onError)
    send()
  })
}

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true })

export async function openLiveGame(
  host: Page,
  options: {
    questions: readonly object[]
    endScreen?: EndScreen
    experienceMode?: ExperienceMode
    autoTeams?: boolean
    timeLimit?: false
    /** The clean-up needs a session of its own then: signing out ends that of the host. */
    hostSignsOut?: boolean
  },
): Promise<LiveGame> {
  const { baseURL, username, password } = demoEnvironment()
  const hostToken = await login(host, baseURL, username, password)
  const sessionToken = options.hostSignsOut
    ? ((await signIn(baseURL, username, password)).token as string)
    : hostToken
  const title = `CX-Live-${randomUUID()}`
  const playerContexts: BrowserContext[] = []
  const socket = io(baseURL, {
    auth: { sessionToken, clientId: randomUUID() },
    autoConnect: false,
    reconnection: false,
    transports: ["websocket"],
  })
  let quizId: string | undefined
  let saveRequested = false
  let openingGame = false
  const game: LiveGame = {
    host,
    pin: "",
    title,
    playerContexts,
    finalAdvanceSent: false,
    cleanup,
  }

  const connect = () => socketReply(socket, "connect", () => socket.connect(), "connect_error")
  const getConfig = () => socketReply<ManagerConfig>(
    socket,
    "manager:config",
    () => socket.emit("manager:getConfig"),
  )

  const ownGames = async () => {
    const games = await socketReply<Array<{ gameId: string; subject: string }>>(
      socket,
      "manager:gamesData",
      () => socket.emit("manager:listGames"),
    )
    return games.filter((game) => game.subject === title)
  }

  async function cleanup() {
    try {
      if (openingGame) {
        for (const game of await ownGames()) {
          socket.emit("manager:endGame", { gameId: game.gameId })
        }
        await expect
          .poll(ownGames, { message: "Remove the owned live game" })
          .toEqual([])
        const ownResults = async () => (await getConfig()).results.filter((result) => result.subject === title)
        if (game.finalAdvanceSent) {
          await expect
            .poll(async () => (await ownResults()).length, {
              message: "The finished test game persists its own result",
            })
            .toBeGreaterThan(0)
        }
        for (const { id } of await ownResults()) {
          const config = await socketReply<ManagerConfig>(
            socket,
            "manager:config",
            () => socket.emit("results:delete", id),
          )
          expect(
            config.results.some((result) => result.id === id),
            "Remove the owned test result",
          ).toBe(false)
        }
      }
    } finally {
      try {
        if (saveRequested && !quizId) {
          // The save may have committed even though its reply was lost.
          socket.disconnect()
          await connect()
          quizId = (await getConfig()).quizz.find((quiz) => quiz.subject === title)?.id
        }
        if (quizId) {
          const deleted = await socketReply<{ id: string }>(
            socket,
            "quizz:deleteSuccess",
            () => socket.emit("quizz:delete", quizId),
            "quizz:error",
          )
          expect(deleted.id, "Remove the owned test quiz").toBe(quizId)
        }
      } finally {
        socket.disconnect()
        await Promise.all(playerContexts.map((context) => context.close()))
      }
    }
  }

  try {
    await connect()
    saveRequested = true
    const saved = await socketReply<{ id: string }>(
      socket,
      "quizz:saveSuccess",
      () =>
        socket.emit("quizz:save", {
          subject: title,
          questions: options.questions,
        }),
      "quizz:error",
    )
    quizId = saved.id

    const experienceMode = options.experienceMode ?? "classic"
    if (experienceMode !== "classic") await ensureExperienceModesEnabled(host)
    if (options.autoTeams) await ensureTeamModeEnabled(host)
    await host.goto(new URL("/manager/config/play", baseURL).href)
    await host.getByRole("textbox", { name: "Quiz suchen" }).fill(title)
    await host.getByText(title, { exact: true }).click()
    await button(host, "Alle Spieloptionen").click()
    const optionPanel = host.getByRole("dialog", { name: "Spieloptionen" })
    const experience = optionPanel.getByRole("combobox", {
      name: /^(Experience-Modus|Spielwelt)$/,
    })
    if (options.autoTeams) await setTeamModeAuto(host)
    if (experienceMode !== "classic") {
      await expect(
        experience.locator(`option[value="${experienceMode}"]`),
        "The requested experience mode is unlocked",
      ).toBeEnabled()
    }
    if (experienceMode !== "classic" || (await experience.isEnabled())) {
      await experience.selectOption(experienceMode)
      await expect(experience).toHaveValue(experienceMode)
    }
    for (const mode of ["play-team-mode", "play-klassen-mode"]) {
      if (mode === "play-team-mode" && options.autoTeams) continue
      const off = optionPanel
        .getByTestId(mode)
        .locator('input[value="none"], input[value="off"]')
      // A game world prescribes the teams.
      if ((await off.count()) > 0 && (await off.isEnabled())) await off.locator("..").click()
    }
    if (options.endScreen) {
      const endScreenLabels = deManager.gameMode.endScreenMode
      await optionPanel
        .getByRole("radio", { name: endScreenLabels[options.endScreen], exact: true })
        .locator("..")
        .click()
    }
    if (options.timeLimit === false) {
      const limit = optionPanel.getByRole("switch", { name: deManager.play.timeLimit })
      if (await limit.isChecked()) await limit.click()
      await expect(limit).not.toBeChecked()
    }
    await button(host, "Optionen übernehmen").click()
    openingGame = true
    await host
      .getByRole("button", { name: /^(Spiel starten|Zum Warteraum)$/ })
      .click()
    const pinElement = host.getByTestId("game-pin")
    await expect(pinElement, "The host opens its own lobby").toBeVisible({
      timeout: 20_000,
    })
    const pin = (await pinElement.innerText()).replace(/\s+/g, "")
    expect(pin).toMatch(/^\d{6}$/)
    game.pin = pin
    return game
  } catch (error) {
    try {
      await cleanup()
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        "Live-game setup and cleanup failed",
      )
    }
    throw error
  }
}

export async function openPlayerJoin(page: Page, pin: string) {
  const { baseURL } = demoEnvironment()
  await page.addInitScript(() => localStorage.setItem("i18nextLng", "de"))
  await page.goto(new URL("/", baseURL).href)
  await page.getByTestId("pin-input-digit-0").click()
  await page.keyboard.type(pin)
  await expect(page.getByRole("heading", { name: "Wie heisst du?" })).toBeVisible()
}

export async function submitPlayerName(page: Page, name: string) {
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name)
  await button(page, "Mitspielen").click()
}

export async function joinLivePlayer(
  browser: Browser,
  game: LiveGame,
  options: { name: string; viewport: Viewport; deviceScaleFactor?: number },
) {
  const context = await browser.newContext({
    locale: "de-CH",
    viewport: options.viewport,
    deviceScaleFactor: options.deviceScaleFactor,
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  })
  game.playerContexts.push(context)
  const page = await context.newPage()
  await openPlayerJoin(page, game.pin)
  await submitPlayerName(page, options.name)
  const waiting = page.getByTestId("waiting-room")
  await expect(waiting).toBeVisible()
  await expect(game.host.getByText(options.name, { exact: true })).toBeVisible()
  return page
}

/** Opens the display the host's "Satellit" link leads to, paired by the PIN. */
export async function openBeamer(browser: Browser, game: LiveGame, beforeNavigation?: (page: Page) => void | Promise<void>) {
  const gameId = new URL(game.host.url()).pathname.split("/").pop()
  const context = await browser.newContext({
    locale: "de-CH",
    viewport: { width: 1920, height: 1080 },
  })
  game.playerContexts.push(context)
  const page = await context.newPage()
  await beforeNavigation?.(page)
  await page.addInitScript(() => localStorage.setItem("i18nextLng", "de"))
  await page.goto(
    new URL(`/satellite/${gameId}#pin=${game.pin}`, demoEnvironment().baseURL)
      .href,
  )
  const pairedDisplay = page.getByTestId("game-pin").or(
    page.getByTestId(/^(flower-battle|deep-sea|pyramid)-display$/),
  )
  await expect(pairedDisplay.first(), "The beamer is connected to the game").toBeVisible({ timeout: 20_000 })
  return page
}

export async function startLiveGame({ host }: Pick<LiveGame, "host">) {
  const confirm = host
    .getByRole("alertdialog", { name: "Wirklich starten?", exact: true })
    .getByRole("button", { name: "Trotzdem starten", exact: true })
  const lobbyPin = host.getByTestId("game-pin")
  await button(host, "Spiel starten").click()
  await expect
    .poll(async () => (await confirm.isVisible()) || !(await lobbyPin.isVisible()), {
      message: "The game starts or asks the host to confirm",
      timeout: 15_000,
    })
    .toBe(true)
  if (await confirm.isVisible()) await confirm.click()
}

export async function finishExperienceGame(game: LiveGame) {
  const finale = game.host.getByTestId("finale-container")
  const next = game.host.getByTestId("next-btn").and(button(game.host, "Weiter"))
  await expect(next.or(finale).first()).toBeVisible({ timeout: 25_000 })
  if (!(await finale.isVisible())) await next.click()
  game.finalAdvanceSent = true
  await expect(finale).toBeVisible({ timeout: 20_000 })
}

export async function answerLiveQuestion(page: Page, answer: string) {
  const choice = page.getByRole("button").filter({
    has: page.getByText(answer, { exact: true }),
  })
  await expect(choice).toBeEnabled({ timeout: 15_000 })
  await choice.click()
}

export async function advanceLiveQuestion(game: LiveGame, lastRound = false) {
  const { host } = game
  const responses = host.getByTestId("responses-view")
  await expect(responses).toBeVisible({ timeout: 20_000 })
  const next = host.getByTestId("next-btn")
  await next.click()
  // The last reveal advances directly to the finale.
  if (lastRound) {
    game.finalAdvanceSent = true
    return
  }
  const leaderboard = host.getByTestId("leaderboard-table")
  await expect(leaderboard).toBeVisible({ timeout: 20_000 })
  await next.click()
}

export async function playToEnd(
  game: LiveGame,
  rounds: ReadonlyArray<ReadonlyArray<{ page: Page; answer: string }>>,
) {
  await startLiveGame(game)
  for (const [index, answers] of rounds.entries()) {
    await Promise.all(
      answers.map(({ page, answer }) => answerLiveQuestion(page, answer)),
    )
    await advanceLiveQuestion(game, index === rounds.length - 1)
  }
}
