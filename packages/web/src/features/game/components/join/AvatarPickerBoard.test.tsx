import { EVENTS } from "@razzoozle/common/constants"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { avatarArt } from "@razzoozle/web/features/characters/art/avatar"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { button, cleanup, findAll, perform, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { createInstance } from "i18next"
import { act, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import de from "../../../../locales/de/game.json"
import { AVATAR_STYLES } from "@razzoozle/web/features/game/utils/avatarStyles"
import { usePlayerStore } from "../../stores/player"
import AvatarPicker from "./AvatarPicker"

const socket = vi.hoisted(() => {
  const handlers = new Map<string, (_payload: unknown) => void>()
  return { id: "me", emit: vi.fn(), handlers }
})
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { useEffect } = await import("react")
  return {
    useSocket: () => ({ socket }),
    useEvent: (event: string, handler: (_payload: unknown) => void) => {
      useEffect(() => {
        socket.handlers.set(event, handler)
        return () => { socket.handlers.delete(event) }
      }, [event, handler])
    },
  }
})
vi.mock("@razzoozle/web/components/Avatar", () => ({ default: () => null }))

const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, interpolation: { escapeValue: false }, resources: { de: { game: de } } })
type Node = DomElement & { textContent?: string; nodeValue?: string; children: Node[] }
const text = (node: Node): string => node.getAttribute?.("class")?.split(" ").includes("invisible") ? "" :
  node.children.length ? node.children.map(text).filter(Boolean).join(" ") : node.nodeValue ?? node.textContent ?? ""
let container: Node | null = null
const show = (element: ReactNode) => render(
  <div ref={node => { container = node as unknown as Node }}>
    <I18nextProvider i18n={i18n}>{element}</I18nextProvider>
  </div>,
)
const screen = () => text(container!).replace(/\s+/g, " ")
const stubDom = () => {
  setupDom()
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("getComputedStyle", () => ({ width: "300", fontSize: "16", paddingLeft: "0", paddingRight: "0" }))
  Object.assign(document, { fonts: { ready: Promise.resolve() }, visibilityState: "visible" })
}

const faces = () => findAll(p => p["data-face"] !== undefined)

beforeEach(() => {
  stubDom()
  socket.emit.mockClear()
  usePlayerStore.setState({ player: { username: "Lena", points: 0 } })
})
afterEach(async () => {
  // FitText refits once the fonts are ready: let React finish before the DOM goes.
  await act(async () => { await new Promise(resolve => setTimeout(resolve)) })
  cleanup()
  usePlayerStore.getState().reset()
  useThemeStore.setState({ theme: DEFAULT_THEME })
})

it("deals four Raz and four Zoo without changing the choice", () => {
  const done = vi.fn()
  usePlayerStore.getState().setAvatar("dicebear:raz:cat.b3.l2.c1.m")
  show(<AvatarPicker board onDone={done} />)
  for (const label of ["Dein Avatar", "Andere", "Eigenes Bild", "Fertig"]) expect(screen()).toContain(label)
  const first = faces().map(p => p["data-face"] as string)
  expect(new Set(first).size).toBe(8)
  perform(() => faces()[5]!.onClick())
  expect(faces().map(p => p["data-face"])).toEqual(first)
  expect(socket.emit).toHaveBeenCalledWith(EVENTS.PLAYER.SET_AVATAR, { avatar: first[5] })
  expect(faces()[5]!["aria-pressed"]).toBe(true)
  socket.emit.mockClear()
  const ids: string[] = []
  const labels = new Set<string>()
  for (let page = 0; page < 3; page++) {
    const deal = faces().map(p => p["data-face"] as string)
    expect(deal.map(face => face.split(":")[1])).toEqual(["raz", "raz", "raz", "raz", "zoo", "zoo", "zoo", "zoo"])
    for (const face of faces()) {
      const id: string = face["data-face"]
      // Game::projector_avatar (rust/server/src/state/game.rs): two non-empty
      // parts after dicebear:, <= 256 characters. SET_AVATAR also caps it at 200 bytes.
      expect(id).toMatch(/^dicebear:(raz|zoo):[a-z]+\.b\d+\.l\d\.c\d(\.m)?$/u)
      expect(new TextEncoder().encode(id).length).toBeLessThanOrEqual(60)
      ids.push(id.split(".")[0]!)
      expect(face["aria-label"]).toMatch(/^(Raz|Zoo) /u)
      labels.add(face["aria-label"])
    }
    perform(() => button("Andere").onClick())
    expect(faces().some(p => deal.includes(p["data-face"]))).toBe(false)
    expect(screen()).toContain("Ausgewählter Avatar " + de.avatar.figures.zoo.crown)
    expect(usePlayerStore.getState().player?.avatar).toBe(first[5])
  }
  for (const name of ["raz", "zoo"]) {
    expect(ids.filter(id => id.startsWith(`dicebear:${name}:`))).toEqual(
      avatarArt.filter(a => a.figure === name).map(a => `dicebear:${name}:${a.costume}`),
    )
  }
  expect(labels.size).toBe(24)
  expect(faces()[5]!["aria-pressed"]).toBe(true)
  expect(socket.emit).not.toHaveBeenCalled()
  const bee = faces()[4]!["data-face"]
  perform(() => faces()[4]!.onClick())
  expect(socket.emit).toHaveBeenCalledExactlyOnceWith(EVENTS.PLAYER.SET_AVATAR, { avatar: bee })
  expect(faces()[4]!["aria-pressed"]).toBe(true)
  perform(() => button("Andere").onClick())
  expect(screen()).toContain("Ausgewählter Avatar Zoo als Biene")
  expect(socket.emit).toHaveBeenCalledOnce()
  perform(() => button("Fertig").onClick())
  expect(done).toHaveBeenCalledOnce()
})

it("offers figures in reduced mode, and only DiceBear when off without clearing the selection", () => {
  usePlayerStore.getState().setAvatar("dicebear:raz:cat")
  useThemeStore.setState({ theme: { ...DEFAULT_THEME, characterMode: "reduced" } })
  show(<AvatarPicker board />)
  expect(faces().find(p => p["aria-pressed"])?.["aria-label"]).toBe("Raz als Katze")
  perform(() => useThemeStore.setState({ theme: { ...DEFAULT_THEME, characterMode: "off" } }))
  expect(faces().map(p => p["data-face"].split(":")[1])).toEqual([...AVATAR_STYLES, ...AVATAR_STYLES])
  expect(screen()).toContain("Ausgewählter Avatar Raz als Katze")
  expect(usePlayerStore.getState().player?.avatar).toBe("dicebear:raz:cat")
  expect(socket.emit).not.toHaveBeenCalled()
})

it("done_waits_for_the_photo", async () => {
  const done = vi.fn()
  let decoded = () => {}
  const create = document.createElement.bind(document)
  document.createElement = ((tag: string) => tag === "canvas" ? {
    getContext: () => ({ fillRect() {}, drawImage() {} }),
    toDataURL: () => "data:image/jpeg;base64,AAAA",
  } : create(tag)) as typeof create
  vi.stubGlobal("URL", { createObjectURL: () => "blob:photo", revokeObjectURL() {} })
  vi.stubGlobal("Image", class {
    naturalWidth = 400
    naturalHeight = 300
    decode = () => new Promise<void>(resolve => { decoded = resolve })
  })
  const pick = () => perform(() => {
    void findAll(p => p.type === "file")[0]!.onChange({ target: { files: [{ size: 3_000_000 }], value: "photo.jpg" } })
  })

  show(<AvatarPicker board onDone={done} />)
  expect(button("Fertig").disabled).toBeFalsy()
  pick()
  expect(button("Fertig").disabled).toBe(true)
  expect(findAll(p => p.role === "status").map(p => p.children)).toEqual([de.avatar.uploading])
  await act(async () => { decoded() })
  expect(socket.emit).toHaveBeenCalledWith(EVENTS.PLAYER.SET_AVATAR, { avatar: "data:image/jpeg;base64,AAAA" })
  expect(button("Fertig").disabled).toBeFalsy()
  expect(screen()).toContain("Avatar hochgeladen")

  // A face instead of the photo is a choice as well and ends the wait.
  pick()
  perform(() => faces()[0]!.onClick())
  expect(button("Fertig").disabled).toBeFalsy()
  perform(() => button("Fertig").onClick())
  expect(done).toHaveBeenCalledOnce()
})
