import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  cleanup,
  hasText,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import AlertDialog from "./AlertDialog"

const contentProps = vi.hoisted(() => ({
  onCloseAutoFocus: undefined as ((event: Event) => void) | undefined,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("@radix-ui/react-alert-dialog", () => ({
  Root: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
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
})

describe("AlertDialog", () => {
  it("keeps console ink outside the game theme", () => {
    const html = renderToStaticMarkup(
      <AlertDialog title="Title" description="Body" onConfirm={() => {}} />,
    )
    expect(html).toContain("text-[var(--ink)]")
    expect(html).toContain("text-[var(--ink-subtle)]")
    expect(html).toContain("text-[var(--ink-muted)]")
    expect(html).toContain("hover:bg-[var(--surface-2)]")
    expect(html).toContain("console-shell")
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
    expect(html).toContain("hover:bg-field-cream")
    expect(html).not.toContain("text-[var(--ink)]")
    expect(html).not.toContain("text-[var(--ink-subtle)]")
    expect(html).not.toContain("text-[var(--ink-muted)]")
    expect(html).not.toContain("hover:bg-[var(--surface-2)]")
    expect(html).not.toContain("active:bg-[var(--surface-3)]")
    expect(html).not.toContain('class="console-shell')
    expect(contentProps.onCloseAutoFocus).toBe(onCloseAutoFocus)
  })
})
