import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import RejoinQrDialog from "@razzoozle/web/features/game/components/GameWrapper/RejoinQrDialog"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { reply, sent as emitted } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import {
  button,
  cleanup,
  click,
  find,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import Room from "./Room"

/** What Radix calls on Escape, for the dialog that is open. */
const dialog = vi.hoisted(() => ({ escape: () => {} }))

// A closed dialog stays mounted here, as during its fade-out.
vi.mock("@radix-ui/react-alert-dialog", () => {
  const pass = ({ children }: { children?: ReactNode }) => children
  return {
    Root: ({
      open,
      onOpenChange,
      children,
    }: {
      open: boolean
      onOpenChange: (open: boolean) => void
      children?: ReactNode
    }) => {
      if (open) dialog.escape = () => onOpenChange(false)
      return children
    },
    Trigger: pass, Portal: pass, Overlay: () => null, Content: pass, Title: pass,
    Description: pass, Cancel: pass, Action: pass,
  }
})
vi.mock("motion/react", () => ({
  AnimatePresence: ({ children }: { children?: ReactNode }) => children,
  motion: { div: ({ children }: { children?: ReactNode }) => <div>{children}</div> },
}))
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).socketContext)
vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: () => ({ theme: {} }),
}))
vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({ tween: () => ({}) }),
}))
vi.mock("@razzoozle/web/features/game/utils/joinUrl", () => ({
  buildJoinUrl: () => "https://example.invalid",
  resolveJoinBase: () => "https://example.invalid",
}))
vi.mock("@razzoozle/web/components/QRCode", () => ({ default: () => null }))

beforeEach(() => {
  setupDom()
  useManagerStore.setState({
    gameId: "game-1",
    players: [
      { id: "p1", clientId: "c1", username: "Ada", points: 0, streak: 0, connected: true },
    ],
  })
})

afterEach(() => {
  cleanup()
  useManagerStore.getState().reset()
  vi.clearAllMocks()
})

const byTestId = (id: string) => find((p) => p["data-testid"] === id)

it("does not kick the player once Escape has cancelled the question", () => {
  render(<Room data={{ text: "", inviteCode: "123456" }} />)
  void click(byTestId("kick-btn-p1"))
  expect(byTestId("kick-confirm-btn").disabled).toBe(false)

  perform(() => dialog.escape())
  // Enter still reaches the focused button while the dialog fades out.
  expect(byTestId("kick-confirm-btn").disabled).toBe(true)
  void click(byTestId("kick-confirm-btn"))
  expect(emitted(EVENTS.MANAGER.KICK_PLAYER)).toEqual([])

  void click(byTestId("kick-btn-p1"))
  void click(byTestId("kick-confirm-btn"))
  expect(emitted(EVENTS.MANAGER.KICK_PLAYER)).toEqual([{ gameId: "game-1", playerId: "p1" }])
})

it("removes the child on their new connection when the dialog was already open", async () => {
  render(<Room data={{ text: "", inviteCode: "123456" }} />)
  void click(byTestId("kick-btn-p1"))
  await reply(EVENTS.MANAGER.PLAYER_RECONNECTED, { id: "p2", oldId: "p1", username: "Ada" })

  void click(byTestId("kick-confirm-btn"))

  expect(emitted(EVENTS.MANAGER.KICK_PLAYER)).toEqual([{ gameId: "game-1", playerId: "p2" }])
})

it("resumes the game only from the open rejoin dialog", () => {
  render(<RejoinQrDialog inviteCode="123456" statusName={STATUS.PAUSED} />)
  expect(button("game:pause.resumeGame").disabled).toBe(true)
})
