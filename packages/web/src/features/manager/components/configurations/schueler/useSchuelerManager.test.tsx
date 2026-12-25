import { EVENTS } from "@razzoozle/common/constants"
import { act, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  mount,
  mountHook,
  reply,
  resetHarness,
  sent,
  toast,
} from "../testHarness"
import ConfigSchueler from "./ConfigSchueler"
import PinDialog from "./PinDialog"
import { useSchuelerManager } from "./useSchuelerManager"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const harness = await import("../testHarness")
  const baseOn = harness.io.on
  const unsubs = new Map<string, Map<(...args: unknown[]) => void, () => void>>()
  const socket = Object.assign(harness.io, {
    on(event: string, cb: (...args: unknown[]) => void) {
      const unsub = baseOn(event, cb)
      let byEvent = unsubs.get(event)
      if (!byEvent) {
        byEvent = new Map()
        unsubs.set(event, byEvent)
      }
      byEvent.set(cb, unsub)
      return unsub
    },
    off(event: string, cb: (...args: unknown[]) => void) {
      unsubs.get(event)?.get(cb)?.()
      unsubs.get(event)?.delete(cb)
    },
  })
  return {
    useSocket: () => ({
      ...harness.socketContext.useSocket(),
      socket,
    }),
    useEvent: harness.socketContext.useEvent,
  }
})
vi.mock("lucide-react", () => {
  const Icon = () => null
  return {
    Check: Icon,
    ChevronDown: Icon,
    KeyRound: Icon,
    Plus: Icon,
    Power: Icon,
    Printer: Icon,
    RefreshCw: Icon,
    Search: Icon,
    Trash2: Icon,
    Users: Icon,
    X: Icon,
  }
})
vi.mock("@razzoozle/web/components/ui", () => ({
  ActionFooterCompact: () => null,
}))
vi.mock(
  "@razzoozle/web/experiences/shared/test-utils/dom-shim",
  async (importOriginal) => {
    const actual = await importOriginal<
      typeof import("@razzoozle/web/experiences/shared/test-utils/dom-shim")
    >()
    return {
      ...actual,
      createDomDocument: () => {
        const doc = actual.createDomDocument()
        Object.assign(doc.defaultView, {
          location: { origin: "https://example.test" },
        })
        return doc
      },
    }
  },
)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({
  default: (await import("../testHarness")).toast,
}))
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  createPortal: (children: ReactNode) => children,
}))
vi.mock("qr-code-styling", () => ({
  default: class {
    append() {}
  },
}))
vi.mock("@radix-ui/react-dialog", () => ({
  Root: ({ open, children }: { open?: boolean; children: ReactNode }) =>
    open ? <>{children}</> : null,
  Portal: ({ children }: { children: ReactNode }) => <>{children}</>,
  Overlay: () => null,
  Content: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Title: ({ children, ...props }: { children: ReactNode }) => (
    <h2 {...props}>{children}</h2>
  ),
  Close: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock("@radix-ui/react-select", () => ({
  Root: ({ children }: { children: ReactNode }) => <>{children}</>,
  Trigger: ({ children }: { children: ReactNode }) => <button>{children}</button>,
  Value: () => null,
  Portal: ({ children }: { children: ReactNode }) => <>{children}</>,
  Content: ({ children }: { children: ReactNode }) => <>{children}</>,
  Viewport: ({ children }: { children: ReactNode }) => <>{children}</>,
  Item: ({ children }: { children: ReactNode }) => <>{children}</>,
  ItemText: ({ children }: { children: ReactNode }) => <>{children}</>,
  ItemIndicator: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

afterEach(resetHarness)

describe("useSchuelerManager PIN dialog & listener hygiene", () => {
  it("ignores delayed STUDENT_PIN_DATA for student A after requesting student B", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 1,
          displayName: "Ada Example",
          firstName: "Ada",
          lastName: "Example",
          classes: [],
        },
        {
          id: 2,
          displayName: "Lin Example",
          firstName: "Lin",
          lastName: "Example",
          classes: [],
        },
      ],
    })

    await act(async () => manager().handleShowPin(1))
    await act(async () => manager().handleShowPin(2))

    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 2,
      pin: "🐶🐱🐭🐹",
      labels: ["Dog", "Cat", "Mouse", "Hamster"],
    })
    expect(manager().pinView?.studentId).toBe(2)
    expect(manager().pinView?.pin).toBe("🐶🐱🐭🐹")
    expect(manager().pinView?.studentName).toBe("Lin Example")

    // Delayed response for student A must not overwrite student B's dialog.
    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 1,
      pin: "🦊🐻🐼🐨",
      labels: ["Fox", "Bear", "Panda", "Koala"],
    })
    expect(manager().pinView?.studentId).toBe(2)
    expect(manager().pinView?.pin).toBe("🐶🐱🐭🐹")
    expect(manager().pinView?.studentName).toBe("Lin Example")
  })

  it("ignores delayed STUDENT_PIN_DATA after closing the dialog or creating a student", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await act(async () => manager().handleShowPin(1))
    await act(async () => manager().clearPinView())

    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 1,
      pin: "🦊🐻🐼🐨",
      labels: ["Fox", "Bear", "Panda", "Koala"],
    })
    expect(manager().pinView).toBeNull()

    await act(async () => manager().handleShowPin(1))
    await reply(EVENTS.CLASS.STUDENT_CREATED, {
      id: 3,
      displayName: "Mia Neu",
      firstName: "Mia",
      lastName: "Neu",
      pin: "🐸🐵🐔🐧",
      labels: ["Frog", "Monkey", "Chicken", "Penguin"],
      classes: [],
    })
    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 1,
      pin: "🦊🐻🐼🐨",
      labels: ["Fox", "Bear", "Panda", "Koala"],
    })
    expect(manager().pinView?.studentId).toBe(3)
    expect(manager().pinView?.studentName).toBe("Mia Neu")
  })

  it("applies an older STUDENT_CREATED only to the list and keeps the requested pin name", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 1,
          displayName: "Ada Example",
          firstName: "Ada",
          lastName: "Example",
          classes: [],
        },
        {
          id: 2,
          displayName: "Lin Example",
          firstName: "Lin",
          lastName: "Example",
          classes: [],
        },
      ],
    })

    await act(async () => manager().handleCreateStudent("Mia", "Alt"))
    await act(async () => manager().handleShowPin(2))
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 2,
          displayName: "Renamed",
          firstName: "Renamed",
          lastName: "Person",
          classes: [],
        },
      ],
    })
    await reply(EVENTS.CLASS.STUDENT_CREATED, {
      id: 3,
      displayName: "Mia Alt",
      firstName: "Mia",
      lastName: "Alt",
      pin: "🐸🐵🐔🐧",
      labels: ["Frog", "Monkey", "Chicken", "Penguin"],
      classes: [],
    })

    expect(manager().allStudents.some((student) => student.id === 3)).toBe(true)
    expect(manager().pinView).toBeNull()

    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 2,
      pin: "🐶🐱🐭🐹",
      labels: ["Dog", "Cat", "Mouse", "Hamster"],
    })
    expect(manager().pinView?.studentId).toBe(2)
    expect(manager().pinView?.pin).toBe("🐶🐱🐭🐹")
    expect(manager().pinView?.studentName).toBe("Lin Example")
  })

  it("keeps the created student's name after a later list update replaces them", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 2,
          displayName: "Lin Example",
          firstName: "Lin",
          lastName: "Example",
          classes: [],
        },
      ],
    })
    await act(async () => manager().handleShowPin(2))
    await act(async () => manager().handleCreateStudent("Mia", "Neu"))
    await reply(EVENTS.CLASS.STUDENT_CREATED, {
      id: 3,
      displayName: "Mia Neu",
      firstName: "Mia",
      lastName: "Neu",
      pin: "🐸🐵🐔🐧",
      labels: ["Frog", "Monkey", "Chicken", "Penguin"],
      classes: [],
    })
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, { students: [] })
    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 2,
      pin: "🐶🐱🐭🐹",
      labels: ["Dog", "Cat", "Mouse", "Hamster"],
    })

    expect(manager().pinView?.studentId).toBe(3)
    expect(manager().pinView?.pin).toBe("🐸🐵🐔🐧")
    expect(manager().pinView?.studentName).toBe("Mia Neu")
  })

  it("shows the regenerated PIN even if the PIN dialog was closed meanwhile", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await act(async () => manager().setPendingRegenPin({ studentId: 4 }))
    await act(async () => manager().handleRegenPin())

    await reply(EVENTS.CLASS.PIN_REGENERATED, {
      studentId: 4,
      pin: "🐸🐵🐔🐧",
      labels: ["Frog", "Monkey", "Chicken", "Penguin"],
    })
    expect(sent(EVENTS.CLASS.REGEN_PIN)).toEqual([{ studentId: 4 }])
    expect(manager().pinView?.studentId).toBe(4)
    expect(manager().pinView?.pin).toBe("🐸🐵🐔🐧")
  })

  it("renders the student's name inside PinDialog", () => {
    const html = renderToStaticMarkup(
      <PinDialog
        data={{
          studentId: 2,
          studentName: "Lin Example",
          pin: "🐶🐱🐭🐹",
          labels: ["Dog", "Cat", "Mouse", "Hamster"],
        }}
        onClose={vi.fn()}
        onRequestRegen={vi.fn()}
      />,
    )
    expect(html).toContain("Lin Example")
  })

  it("registers socket listeners and fetches lists only once when ConfigSchueler mounts", async () => {
    await mount(<ConfigSchueler />)
    await reply(EVENTS.CLASS.DATA, [{ id: 1, name: "1a" }])
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [{ id: 1, displayName: "Ada Example", classes: [{ id: 1, name: "1a" }] }],
    })

    expect(sent(EVENTS.CLASS.LIST_ALL_STUDENTS)).toHaveLength(1)
    expect(sent(EVENTS.CLASS.LIST)).toHaveLength(1)

    await reply(EVENTS.CLASS.ERROR, "errors:class.studentPinFailed")
    expect(toast.error).toHaveBeenCalledTimes(1)
  })
})
