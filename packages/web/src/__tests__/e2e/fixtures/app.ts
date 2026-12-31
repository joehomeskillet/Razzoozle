// The real app in a browser without a server: built once, its socket replaced, its
// state taken from a view of ansichten.ts.
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, type BrowserContext, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build, loadConfigFromFile, type Plugin } from "vite"
import { EVENTS } from "../../../../../common/src/constants"
import { GAME_ID, INVITE_CODE, roster, type Ansicht, type Game } from "./ansichten"
import { preparePage } from "./kontrast"

const WEB = fileURLToPath(new URL("../../../../", import.meta.url))
const ORIGIN = "https://contrast.invalid"
const SOCKET = "\0contrast-socket"
const PWA = "\0contrast-pwa"
export const SIZES = {
  presenter: { width: 1366, height: 768 },
  display: { width: 1920, height: 1080 },
  player: { width: 390, height: 844 },
}
const PATHS = {
  presenter: `/party/manager/${GAME_ID}`,
  display: `/display/play?gameId=${GAME_ID}`,
  player: `/party/${GAME_ID}`,
}
export const app = { html: "", js: "", css: "", offline: "" }
const emittedSvg = new Map<string, string>()
export const COLOR_MIX = "(color: color-mix(in srgb, red, blue))"
/** Says on every page which branch of @supports is in force. */
const PROBE = `<style>@supports ${COLOR_MIX} { :root { --contrast-pass: modern } }
  @supports not ${COLOR_MIX} { :root { --contrast-pass: chrome100 } }</style>`

/**
 * Stands in for socket.io-client: connects at once, sends nothing, receives what the
 * test says. A request with an acknowledgement gets its entry of `window.gameReplies`.
 */
const socketModule = `
  const emitter = () => {
    const handlers = new Map()
    const of = (event) => handlers.get(event) ?? handlers.set(event, new Set()).get(event)
    return {
      on: (event, handler) => void of(event).add(handler),
      off: (event, handler) => void of(event).delete(handler),
      fire: (event, ...args) => [...of(event)].map((handler) => handler(...args)).length,
    }
  }
  let dropped = false
  const socket = {
    ...emitter(),
    id: "socket-0",
    connected: false,
    sendBuffer: [],
    io: { ...emitter(), opts: {}, engine: { transport: { name: "websocket" } } },
    once: (event, handler) => {
      const run = (...args) => { socket.off(event, run); handler(...args) }
      socket.on(event, run)
    },
    emit: (...message) => {
      window.game.sent.push(message)
      return socket
    },
    timeout: () => ({ emitWithAck: (event, ...args) => new Promise((resolve, reject) => {
      socket.timeout().emit(event, ...args, (error, reply) => error ? reject(error) : resolve(reply))
    }), emit: (event, ...args) => {
      window.game.sent.push([event, ...args])
      const replies = { ${JSON.stringify(EVENTS.MANAGER.GET_CONFIG)}: true, ...window.gameReplies }
      if (event in replies) args.at(-1)?.(null, replies[event])
      else args.at(-1)?.(new Error("no server"))
    } }),
    onAny: () => {},
    offAny: () => {},
    // Not at once: the provider listens after the page has asked for a connection.
    connect: () => setTimeout(() => {
      if (dropped || socket.connected) return
      socket.connected = true
      socket.fire("connect")
    }),
    disconnect: () => {
      if (!socket.connected) return
      socket.connected = false
      socket.fire("disconnect")
    },
  }
  window.game = {
    /** Everything the app has sent. */
    sent: [],
    connected: () => socket.connected,
    receive: socket.fire,
    drop: () => {
      dropped = true
      socket.disconnect()
      for (let i = 0; i < 3; i++) socket.io.fire("reconnect_attempt")
    },
  }
  export class NodeWebSocket {}
  export class NodeXHR {}
  export class Socket {}
  export const io = () => socket
`

export async function buildApp(entry = "src/main.tsx") {
  const bundle = await build({
    root: WEB,
    configFile: false,
    envDir: false,
    logLevel: "error",
    define: { __APP_VERSION__: JSON.stringify("contrast") },
    resolve: { alias: { "@razzoozle/web": join(WEB, "src"), "@razzoozle/common": join(WEB, "../common/src") } },
    plugins: [tailwindcss(), {
      name: "contrast-app",
      enforce: "pre",
      resolveId: (id) => ({ "socket.io-client": SOCKET, "virtual:pwa-register": PWA })[id],
      load: (id) => ({ [SOCKET]: socketModule, [PWA]: "export const registerSW = () => {}" })[id],
    }],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: ["chrome100", "ios16.0"],
      rolldownOptions: { input: join(WEB, entry), output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected one bundle")
  // A worker that has already built for another file starts over.
  app.js = ""
  app.css = ""
  emittedSvg.clear()
  for (const file of bundle.output) {
    if (file.type === "chunk") app.js += file.code
    else if (file.fileName.endsWith(".css")) app.css += String(file.source)
    else if (file.fileName.endsWith(".svg")) {
      emittedSvg.set(`/${file.fileName}`, typeof file.source === "string" ? file.source : Buffer.from(file.source).toString())
    }
  }
  app.html = (await readFile(join(WEB, "index.html"), "utf8")).replace("/src/main.tsx", "/app.js")
    .replace("</head>", `<link rel="stylesheet" href="/app.css">${PROBE}</head>`)
  if (entry !== "src/main.tsx") return
  // The offline page takes its colours and texts from the build.
  const config = await loadConfigFromFile({ command: "build", mode: "production" }, join(WEB, "vite.config.ts"))
  const plugins = await Promise.all((config?.config.plugins ?? []).flat() as (Plugin | Promise<Plugin>)[])
  const generate = plugins.find((plugin) => plugin?.name === "prepare-precache-assets")?.generateBundle as (() => void) | undefined
  generate?.call({ emitFile: ({ source }: { source: string }) => { app.offline = source.replace("</head>", `${PROBE}</head>`) } } as never)
  if (!app.offline) throw new Error("vite.config.ts emits no offline.html")
}

const map = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="#a9c8d8"/><path d="M90 120l240-60 190 90 160 40-90 220-260 40-170-120z" fill="#d9cfa8"/></svg>'

export async function serve(page: Page | BrowserContext) {
  const files: Record<string, { contentType: string, body: string }> = {
    "/app.js": { contentType: "text/javascript", body: app.js },
    "/app.css": { contentType: "text/css", body: app.css },
    "/offline.html": { contentType: "text/html", body: app.offline },
    "/media/karte.svg": { contentType: "image/svg+xml", body: map },
  }
  await page.route(`${ORIGIN}/**`, (route) => {
    const { pathname } = new URL(route.request().url())
    const file = files[pathname]
    if (file) return route.fulfill(file)
    const svg = emittedSvg.get(pathname)
    if (svg) return route.fulfill({ contentType: "image/svg+xml", body: svg })
    if (route.request().resourceType() === "document") {
      // Like rust/server/src/http/security_headers.rs: only our own pages may hold a page in a frame.
      return route.fulfill({ contentType: "text/html", headers: { "X-Frame-Options": "SAMEORIGIN" }, body: app.html })
    }
    const path = join(WEB, "public", pathname)
    return existsSync(path) ? route.fulfill({ path }) : route.fulfill({ status: 404 })
  })
}

type FakeSocket = Window & { game?: { connected: () => boolean, receive: (event: string, ...args: unknown[]) => number, drop: () => void } }

const remote = (page: Page): Game => ({
  // The page listens a moment after it has loaded.
  receive: (event, ...args) => expect.poll(
    () => page.evaluate(([event, args]) => (window as FakeSocket).game?.receive(event, ...args) ?? 0, [event, args] as const),
    { message: `nobody listens to ${event}`, timeout: 30_000 },
  ).toBeGreaterThan(0),
  drop: () => page.evaluate(() => (window as FakeSocket).game!.drop()),
})

/** In the browser before the page loads. A scene without WebGL asks for WebGPU next. */
function withoutWebgl(mode: Ansicht["webgl"]) {
  if (!mode) return
  const gpu = mode === "pending" ? { requestAdapter: () => new Promise(() => {}) } : undefined
  Object.defineProperty(Navigator.prototype, "gpu", { get: () => gpu })
  const canvas = HTMLCanvasElement.prototype as unknown as { getContext: (type: string, ...rest: unknown[]) => unknown }
  const create = canvas.getContext
  canvas.getContext = function getContext(this: unknown, type, ...rest) {
    return type.startsWith("webgl") ? null : create.call(this, type, ...rest)
  }
}

/** Opens the view and waits until it is ready to be measured. */
export async function open(page: Page, view: Ansicht, css = "", viewport = SIZES[view.audience], language = "de") {
  const { audience, status, data = {}, players = [], teams = false } = view
  await page.setViewportSize(viewport)
  await page.addInitScript(preparePage)
  await page.addInitScript(withoutWebgl, view.webgl)
  await view.beforeOpen?.(page)
  await page.addInitScript(({ css, language }) => {
    localStorage.setItem("i18nextLng", language)
    if (css) document.addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: css })))
  }, { css, language })
  await serve(page)
  await page.goto(ORIGIN + (view.path ?? PATHS[audience]))

  const game = remote(page)
  const { receive } = game
  const currentQuestion = { current: 2, total: 6 }
  if (view.path !== "/offline.html") await page.waitForFunction(() => (window as FakeSocket).game?.connected())
  if (status && audience === "presenter") {
    await receive(EVENTS.MANAGER.SUCCESS_RECONNECT, {
      gameId: GAME_ID, hasControl: true, status: { name: status, data }, players: roster(players, teams), currentQuestion,
    })
    // The PIN for the toolbar, which has no use for it once the game is over.
    if (status !== "FINISHED") await receive(EVENTS.MANAGER.GAMES_DATA, [{ gameId: GAME_ID, inviteCode: INVITE_CODE }])
  } else if (status && audience === "display") {
    await receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: GAME_ID })
    await receive(EVENTS.GAME.UPDATE_QUESTION, currentQuestion)
    await receive(EVENTS.GAME.STATUS, { name: status, data })
  } else if (status) {
    await receive(EVENTS.PLAYER.SUCCESS_RECONNECT, {
      gameId: GAME_ID, status: { name: status, data }, player: { username: "Lena", points: 1200 }, currentQuestion,
    })
  }
  if (view.experience) await receive(EVENTS.EXPERIENCE.TRANSITION, view.experience)
  await view.act?.(page, game)
  await page.locator(view.shows).first().waitFor({ timeout: 60_000 }).catch(() => { throw new Error(`${view.shows} did not appear`) })
  await page.evaluate(() => document.fonts.ready)
  // Entrances are over, everything that goes on moving still does.
  await page.waitForTimeout(view.settle ?? 2000)
}
