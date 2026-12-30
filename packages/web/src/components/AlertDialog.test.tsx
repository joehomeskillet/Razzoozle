import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  button,
  cleanup,
  hasText,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import AlertDialog from "./AlertDialog"
import type { DialogSize } from "./manager/DialogPanel"

const contentProps = vi.hoisted(() => ({
  onCloseAutoFocus: undefined as ((event: Event) => void) | undefined,
}))
/** What Radix calls for the trigger, Escape, Cancel and Confirm. */
const root = vi.hoisted(() => ({
  onOpenChange: undefined as ((open: boolean) => void) | undefined,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("@radix-ui/react-alert-dialog", () => ({
  Root: ({
    children,
    onOpenChange,
  }: {
    children?: ReactNode
    onOpenChange?: (open: boolean) => void
  }) => {
    root.onOpenChange = onOpenChange
    return <div>{children}</div>
  },
  Trigger: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Portal: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Overlay: () => null,
  Content: ({
    children,
    className,
    onCloseAutoFocus,
  }: {
    children?: ReactNode
    className?: string
    onCloseAutoFocus?: (event: Event) => void
  }) => {
    contentProps.onCloseAutoFocus = onCloseAutoFocus
    return <div className={className}>{children}</div>
  },
  Title: ({ children, className }: { children?: ReactNode; className?: string }) => (
    <h2 className={className}>{children}</h2>
  ),
  Description: ({ children, className }: { children?: ReactNode; className?: string }) => (
    <p className={className}>{children}</p>
  ),
  Cancel: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Action: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))

describe("AlertDialog while it fades out", () => {
  afterEach(cleanup)

  it("keeps the text of the target its caller has already cleared", () => {
    setupDom()
    const dialog = (target: string | null) => (
      <AlertDialog
        open={target !== null}
        title="Delete"
        description={target ? `Delete ${target}?` : "Delete ?"}
        onConfirm={() => {}}
      />
    )
    render(dialog("Quiz A"))
    render(dialog(null))
    expect(hasText("Delete Quiz A?")).toBe(true)

    render(dialog("Quiz B"))
    expect(hasText("Delete Quiz B?")).toBe(true)
  })

  it("names what stays as it is instead of a bare cancel", () => {
    const labels = (cancelLabel?: string) => renderToStaticMarkup(
      <AlertDialog open title="Sign out?" description="Saved." cancelLabel={cancelLabel} onConfirm={() => {}} />,
    )
    expect(labels()).toContain("common:cancel")
    expect(labels("Keep answering")).toContain("Keep answering")
    expect(labels("Keep answering")).not.toContain("common:cancel")
  })

  it("offers a third way out between Cancel and Confirm, locked while it closes", () => {
    setupDom()
    const discard = vi.fn()
    const dialog = (open: boolean) => (
      <AlertDialog
        open={open}
        title="Discard?"
        description="Changed."
        extraAction={{ label: "Discard", onClick: discard }}
        onConfirm={() => {}}
      />
    )
    const html = renderToStaticMarkup(dialog(true))
    const positions = ["common:cancel", "Discard</div>", "common:confirm"].map((text) => html.indexOf(text))
    expect(positions).not.toContain(-1)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))

    render(dialog(true))
    expect(button("Discard").disabled).toBe(false)
    render(dialog(false))
    expect(button("Discard").disabled).toBe(true)
  })

  // Enter still reaches the focused button while the dialog fades out.
  const confirmDisabled = () => button("common:confirm").disabled

  it("locks the confirm button at once when its caller closes it", () => {
    setupDom()
    const dialog = (open: boolean) => (
      <AlertDialog open={open} title="Delete" description="Sure?" onConfirm={() => {}} />
    )
    render(dialog(true))
    expect(confirmDisabled()).toBe(false)
    render(dialog(false))
    expect(confirmDisabled()).toBe(true)
  })

  it("locks the confirm button at once when it opens and closes on its own", () => {
    setupDom()
    const onOpenChange = vi.fn()
    render(
      <AlertDialog
        trigger={<button type="button">open</button>}
        title="Delete"
        description="Sure?"
        onConfirm={() => {}}
        onOpenChange={onOpenChange}
      />,
    )
    perform(() => root.onOpenChange?.(true))
    expect(confirmDisabled()).toBe(false)
    perform(() => root.onOpenChange?.(false))
    expect(confirmDisabled()).toBe(true)
    expect(onOpenChange.mock.calls).toEqual([[true], [false]])
  })
})

describe("AlertDialog", () => {
  it("keeps console ink outside the game theme", () => {
    const html = renderToStaticMarkup(
      <AlertDialog title="Title" description="Body" onConfirm={() => {}} />,
    )
    expect(html).toContain("text-ink")
    expect(html).toContain("text-ink-subtle")
    expect(html).toContain("text-ink-muted")
    expect(html).toContain("button-secondary")
    expect(html).toContain("console-shell")
  })

  it("w0_dialog_explicit_sizes_and_pinned_actions", () => {
    const parts = (size?: DialogSize) => {
      const html = renderToStaticMarkup(
        <AlertDialog size={size} title="Title" description="Body" onConfirm={() => {}} />,
      )
      const classes = (tag: string) => new RegExp(`<${tag} class="([^"]*)"`).exec(html)?.[1].split(" ")
      return { content: /<div class="([^"]*dialog-center[^"]*)"/.exec(html)?.[1].split(" "), description: classes("p") }
    }
    for (const size of ["s", "m", "l", "xl"] as const) {
      expect(parts(size).content).toContain(`dialog-${size}`)
      expect(parts(size).description).toContain("overflow-y-auto")
    }
    expect(parts().content).toEqual(expect.arrayContaining(["max-w-lg", "max-h-dvh", "overflow-y-auto", "p-6"]))
    expect(parts().description).not.toContain("overflow-y-auto")
  })

  it("uses stage text tokens in the game theme and forwards close focus", () => {
    const onCloseAutoFocus = vi.fn()
    const html = renderToStaticMarkup(
      <AlertDialog
        gameTheme
        title="Title"
        description="Body"
        onConfirm={() => {}}
        onCloseAutoFocus={onCloseAutoFocus}
      />,
    )
    expect(html).toContain("text-field-ink")
    expect(html).toContain("text-field-ink/70")
    expect(html).toContain("button-stage")
    expect(html).not.toContain("text-ink")
    expect(html).not.toContain("text-ink-subtle")
    expect(html).not.toContain("text-ink-muted")
    expect(html).not.toContain("button-secondary")
    expect(html).not.toContain("active:bg-surface-3")
    expect(html).not.toContain('class="console-shell')
    expect(contentProps.onCloseAutoFocus).toBe(onCloseAutoFocus)
  })
})
