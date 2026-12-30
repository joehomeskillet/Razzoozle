import { renderToStaticMarkup } from "react-dom/server"
import * as React from "react"
import { describe, expect, it, vi } from "vitest"
import { Gauge } from "lucide-react"

import DialogPanel, { getInitialFocusTarget } from "./DialogPanel"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

let lastDialogContentProps: Record<string, unknown> | null = null

vi.mock("@radix-ui/react-dialog", () => {
  const Root = ({ children }: { children: React.ReactNode }) => <>{children}</>
  const Portal = ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  )
  const Overlay = ({
    className,
    ...props
  }: {
    className?: string
    [key: string]: unknown
  }) => <div className={className} {...props} />
  const Content = ({
    children,
    className,
    ...props
  }: {
    children: React.ReactNode
    className?: string
    [key: string]: unknown
  }) => {
    lastDialogContentProps = props
    return (
      <div className={className} {...props}>
        {children}
      </div>
    )
  }
  const Title = ({
    children,
    ...props
  }: {
    children: React.ReactNode
    [key: string]: unknown
  }) => <h2 {...props}>{children}</h2>
  const Close = ({
    asChild,
    children,
    ...props
  }: {
    asChild?: boolean
    children: React.ReactElement
    [key: string]: unknown
  }) => {
    if (asChild && React.isValidElement(children)) {
      return React.cloneElement(
        children,
        props as React.ComponentProps<"button">,
      )
    }
    return <button {...props}>{children}</button>
  }

  return { Root, Portal, Overlay, Content, Title, Close }
})

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom")
  return {
    ...actual,
    createPortal: (children: React.ReactNode) => children,
  }
})

describe("getInitialFocusTarget", () => {
  it("skips the close button and returns the next focusable descendant", () => {
    const closeButton = {} as HTMLElement
    const first = {} as HTMLElement
    const second = {} as HTMLElement
    const container = {
      querySelectorAll: () => [closeButton, first, second],
    } as unknown as Element

    expect(getInitialFocusTarget(container, closeButton)).toBe(first)
  })

  it("returns null when only the close button is focusable", () => {
    const closeButton = {} as HTMLElement
    const container = {
      querySelectorAll: () => [closeButton],
    } as unknown as Element

    expect(getInitialFocusTarget(container, closeButton)).toBeNull()
  })

  it("returns null when nothing is focusable at all", () => {
    const container = { querySelectorAll: () => [] } as unknown as Element

    expect(getInitialFocusTarget(container, null)).toBeNull()
  })
})

describe("DialogPanel", () => {
  const renderPanel = (
    props: Partial<React.ComponentProps<typeof DialogPanel>> = {},
  ) => {
    lastDialogContentProps = null
    return renderToStaticMarkup(
      <DialogPanel
        open
        onOpenChange={() => {}}
        titleId="dialog-title"
        title="Titel"
        contentId="panel"
        {...props}
      >
        <div>body</div>
      </DialogPanel>,
    )
  }

  it("centers the footer actions without stretching them", () => {
    const html = renderPanel({
      footer: <button data-testid="footer-action">Go</button>,
    })

    expect(html).toContain('data-testid="footer-action"')
    const footerIndex = html.indexOf('data-testid="footer-action"')
    const wrapperOpen = html.lastIndexOf("<div", footerIndex)
    expect(html.slice(wrapperOpen, footerIndex)).toContain(
      "mt-6 flex flex-wrap items-center justify-end gap-2",
    )
  })

  it("swallows clicks and keys while it fades out", () => {
    const press = (name: "onClickCapture" | "onKeyDownCapture") => {
      const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() }
      ;(lastDialogContentProps?.[name] as ((e: typeof event) => void) | undefined)?.(event)
      return event.preventDefault.mock.calls.length + event.stopPropagation.mock.calls.length
    }

    renderPanel()
    expect(press("onClickCapture") + press("onKeyDownCapture")).toBe(0)
    renderPanel({ open: false })
    expect([press("onClickCapture"), press("onKeyDownCapture")]).toEqual([2, 2])
  })

  it("w0_dialog_explicit_sizes_and_pinned_actions", () => {
    const footer = <button type="button">Go</button>
    for (const size of ["s", "m", "l", "xl"] as const) {
      const html = renderPanel({ size, maxWidth: "md", footer })
      const content = /<div class="([^"]*)"[^>]*id="panel"/.exec(html)?.[1].split(" ")

      expect(content).toContain(`dialog-${size}`)
      expect(content).not.toContain("max-w-md")
      // Only the body scrolls: title and actions are its siblings.
      expect(html).toMatch(/<\/h2>.*<div data-dialog-body="true"[^>]*><div>body<\/div><\/div><div [^>]*><button type="button">Go/)
    }
  })

  it("w0_dialog_implicit_size_and_print_are_unchanged", () => {
    for (const [maxWidth, width] of [[undefined, "max-w-lg"], ["md", "max-w-md"]] as const) {
      const html = renderPanel({ maxWidth })
      const content = /<div class="([^"]*)"[^>]*id="panel"/.exec(html)?.[1].split(" ")

      expect(content).toEqual(expect.arrayContaining([width, "max-h-dvh", "overflow-y-auto", "p-6"]))
      // Print rules address the children of the dialog directly.
      expect(html).toContain("</div><div>body</div></div>")
      expect(html).not.toContain("data-dialog-body")
    }
  })

  it("omits the footer wrapper entirely when no footer is given", () => {
    const html = renderPanel()

    expect(html).not.toContain("mt-6 flex flex-wrap items-center justify-end gap-2")
  })

  it("renders an optional header icon before the title and an optional subtitle", () => {
    const html = renderPanel({ headerIcon: Gauge, subtitle: "Sub line" })

    expect(html).toContain("lucide-gauge")
    expect(html).toContain("Sub line")
  })

  it("renders neither header icon nor subtitle by default", () => {
    const html = renderPanel()

    expect(html).not.toContain("lucide-gauge")
  })

  it("focuses the first non-close focusable element on open instead of the × button", () => {
    const focusTarget = { focus: vi.fn() }
    const closeButton = {}
    const container = {
      querySelector: vi.fn().mockReturnValue(closeButton),
      querySelectorAll: vi.fn().mockReturnValue([closeButton, focusTarget]),
    }
    const getElementById = vi.fn().mockReturnValue(container)
    const originalDocument = (globalThis as Record<string, unknown>).document
    ;(globalThis as Record<string, unknown>).document = { getElementById }

    renderPanel()

    const onOpenAutoFocus = lastDialogContentProps?.onOpenAutoFocus as
      | ((event: { preventDefault: () => void }) => void)
      | undefined
    expect(onOpenAutoFocus).toBeTypeOf("function")

    const preventDefault = vi.fn()
    onOpenAutoFocus?.({ preventDefault })

    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(getElementById).toHaveBeenCalledWith("panel")
    expect(container.querySelector).toHaveBeenCalledWith(
      "[data-dialog-close-button]",
    )
    expect(focusTarget.focus).toHaveBeenCalledTimes(1)

    ;(globalThis as Record<string, unknown>).document = originalDocument
  })

  it("pins the console tokens on the portaled content", () => {
    const content = /<div class="([^"]*)"[^>]*id="panel"/.exec(renderPanel())

    expect(content?.[1].split(" ")).toContain("console-shell")
  })

  it("focuses Close when no other control is available", () => {
    const close = { focus: vi.fn() }
    const container = { querySelector: () => close, querySelectorAll: () => [close] }
    vi.stubGlobal("document", { getElementById: () => container })
    try {
      renderPanel()
      const focus = lastDialogContentProps?.onOpenAutoFocus as (event: Event) => void
      focus(new Event("open"))
      expect(close.focus).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("does not wire onOpenAutoFocus when no contentId is given", () => {
    renderPanel({ contentId: undefined })

    expect(lastDialogContentProps?.onOpenAutoFocus).toBeUndefined()
  })
})
