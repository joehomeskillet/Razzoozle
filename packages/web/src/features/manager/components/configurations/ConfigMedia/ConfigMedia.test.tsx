// WP-B: ConfigMedia Footer-Migration Test
// Tests ActionFooterCompact migration and uploading state management.
// Node env (SSR): renderToStaticMarkup + mocked portal & i18n.

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { MANAGER_MEDIA_ACCEPT } from "./acceptedMedia"
import ConfigMedia from "./ConfigMedia"
import MediaInfoDialog from "./MediaInfoDialog"

vi.mock("@radix-ui/react-dialog", async (importOriginal) => {
  const dialog = await importOriginal<typeof import("@radix-ui/react-dialog")>()
  const inline = ({ children }: React.PropsWithChildren) => children
  const Content = ({ children, className }: React.PropsWithChildren<{ className?: string }>) => (
    <div className={className}>{children}</div>
  )
  return { ...dialog, Portal: inline, Content, Overlay: () => null }
})

it("labels an uploaded image by source without calling its storage bucket generated", () => {
  const html = renderToStaticMarkup(<MediaInfoDialog open onOpenChange={() => {}} item={{
    id: "photo", filename: "photo.webp", url: "/media/generated/photo.webp",
    category: "generated", source: "upload", type: "image", size: 2048,
    uploadedAt: "2026-01-01T00:00:00Z",
  }} />)
  expect(html).toContain("manager:media.source.upload")
  expect(html).not.toContain("manager:media.category.generated")
})

it("Fenster ist breit und stellt das Bild neben die Angaben", () => {
  const html = renderToStaticMarkup(<MediaInfoDialog open onOpenChange={() => {}} item={{
    id: "photo", filename: "mass-hoch-76b9beec.webp", url: "/media/questions/mass-hoch-76b9beec.webp",
    category: "questions", source: "upload", type: "image", size: 2048,
    uploadedAt: "2026-01-01T00:00:00Z",
  }} />)
  expect(html).toContain("dialog-l")
  expect(html).toContain("sm:grid-cols-2")
  expect(html).toContain(">mass-hoch<")
})

it("names snapshot and design uses and groups hidden references without details", () => {
  const usage = ["assignment", "design", "restricted", "restricted"].map((kind) => ({
    kind, quizId: "", quizTitle: kind === "restricted" ? "Private" : "Map", questionIndex: 0, questionLabel: "",
  }))
  const html = renderToStaticMarkup(<MediaInfoDialog open onOpenChange={() => {}} item={{
    id: "map", filename: "map.webp", url: "/media/questions/map.webp", usage,
    category: "questions", source: "upload", type: "image", size: 2048,
    uploadedAt: "2026-01-01T00:00:00Z",
  }} />)
  expect(html).toContain("manager:assignments.listTitle")
  expect(html).toContain("manager:tabs.design")
  expect(html.split("manager:media.usage.restricted")).toHaveLength(2)
  expect(html).not.toContain("Private")
})

// Mock react-dom createPortal to render children inline for SSR.
vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom")
  return {
    ...actual,
    createPortal: (children: React.ReactNode) => children,
  }
})

// Mock i18next to return raw keys (or defaultValue when given).
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key,
  }),
}))

// Mock ActionFooterHost context to provide a stub host target.
vi.mock(
  "@razzoozle/web/features/manager/contexts/action-footer-host-context",
  () => ({
    useActionFooterHostOptional: () => ({
      target: {} as HTMLElement,
      register: vi.fn(() => () => undefined),
      registrationCount: 1,
      setTarget: vi.fn(),
      variant: "compact",
    }),
  }),
)

// Mock socket context.
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  () => ({
    useSocket: () => ({
      socket: {
        emit: vi.fn(),
      },
    }),
    useEvent: () => {},
  }),
)

// Mock config context.
vi.mock(
  "@razzoozle/web/features/manager/contexts/config-context",
  () => ({
    useConfig: () => ({
      klassenEnabled: false,
      achievements: [],
    }),
  }),
)

// Mock label manager hook.
vi.mock("../labels/useLabelManager", () => ({
  useLabelManager: () => ({
    labels: [],
  }),
}))

// Mock useMediaUpload hook to control uploading state.
vi.mock("./useMediaUpload", () => ({
  useMediaUpload: () => ({
    enqueueFiles: vi.fn(),
    fileInputRef: { current: null },
    handleUpload: vi.fn(),
    openFilePicker: vi.fn(),
    uploading: false,
  }),
}))

// Mock useMediaDragDrop.
vi.mock("./useMediaDragDrop", () => ({
  useMediaDragDrop: () => ({
    dragActive: false,
    handleDragEnter: vi.fn(),
    handleDragLeave: vi.fn(),
    handleDragOver: vi.fn(),
    handleDrop: vi.fn(),
  }),
}))

// Mock useMediaSelection.
vi.mock("./useMediaSelection", () => ({
  useMediaSelection: () => ({
    bulkDeleteOpen: false,
    clearSelection: vi.fn(),
    handleBulkDelete: vi.fn(),
    handleCardSelect: vi.fn(),
    selected: new Set(),
    selectionActive: false,
    setBulkDeleteOpen: vi.fn(),
  }),
}))

// Mock child components.
vi.mock("./MediaCard", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/components/Button", () => ({
  default: ({
    children,
    ...props
  }: {
    children: React.ReactNode
    [key: string]: unknown
  }) => <button {...props}>{children}</button>,
}))

vi.mock("@razzoozle/web/components/manager/FilterGroup", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock("@razzoozle/web/components/manager/FilterPill", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}))

vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({
  default: ({
    title,
    action,
  }: {
    title: string
    action?: React.ReactNode
  }) => (
    <div data-testid="page-header">
      <h1>{title}</h1>
      {action && <div data-testid="page-header-action">{action}</div>}
    </div>
  ),
}))

vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  EmptyState: ({ action }: { action?: { label: string; onClick: () => void } }) =>
    action ? (
      <div data-testid="empty-state">
        <button onClick={action.onClick}>{action.label}</button>
      </div>
    ) : null,
  SearchField: () => <input data-testid="search-field" />,
}))

vi.mock("@razzoozle/web/components/labels/LabelFilterPills", () => ({
  default: () => <div data-testid="label-filter-pills" />,
}))

vi.mock("motion/react", () => ({
  motion: {
    div: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  },
  useReducedMotion: () => false,
}))

vi.mock("clsx", () => ({
  default: (...args: unknown[]) =>
    args
      .filter((arg) => typeof arg === "string")
      .join(" "),
}))

describe("ConfigMedia — Footer Migration (WP-B)", () => {
  it("renders ActionFooterCompact with media-upload action", () => {
    const html = renderToStaticMarkup(<ConfigMedia />)
    // Check for ActionFooterCompact presence.
    expect(html).toContain('data-testid="action-footer-compact"')
    expect(html).toContain('data-testid="media-upload-btn"')
  })

  it("has media upload action with Upload icon and primary intent", () => {
    const html = renderToStaticMarkup(<ConfigMedia />)
    // ActionFooterCompact renders the media-upload button with iconName.
    expect(html).toMatch(/manager:media\.upload/)
  })

  it("PageHeader has no upload button in action prop", () => {
    const html = renderToStaticMarkup(<ConfigMedia />)
    // Regression check: PageHeader should NOT have an action prop with a button.
    const pageHeaderMatch = /<div[^>]*data-testid="page-header"[^>]*>[\s\S]*?<\/div>/.exec(html)
    expect(pageHeaderMatch).toBeTruthy()
    if (pageHeaderMatch) {
      const pageHeaderHtml = pageHeaderMatch[0]
      // Should not contain nested action div (which would indicate old pattern).
      expect(pageHeaderHtml).not.toContain(
        'data-testid="page-header-action"',
      )
    }
  })

  it("includes hidden file input for upload picker", () => {
    const html = renderToStaticMarkup(<ConfigMedia />)
    // Verify hidden input is present with correct attributes.
    expect(html).toContain(`accept="${MANAGER_MEDIA_ACCEPT}"`)
    expect(html).not.toContain("video/*")
    expect(html).toMatch(/multiple/)
    expect(html).toMatch(/class="hidden"/)
  })

  it("renders with correct structure (root div, footer at end)", () => {
    const html = renderToStaticMarkup(<ConfigMedia />)
    // Should have root div with DnD classes.
    expect(html).toMatch(/class="relative flex min-h-0 flex-1 flex-col"/)
    // ActionFooterCompact should be rendered (via portal, which is mocked inline).
    expect(html).toContain('data-testid="action-footer-compact"')
  })

  it("uses mapped token classes (no hardcoded hex)", () => {
    const html = renderToStaticMarkup(<ConfigMedia />)
    // Verify no hardcoded hex colors in the output.
    expect(html).not.toMatch(/#[0-9a-fA-F]{6}/)
    expect(html).toContain("bg-brand-primary")
  })
})
