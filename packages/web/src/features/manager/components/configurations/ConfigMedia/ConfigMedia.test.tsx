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
  const html = renderToStaticMarkup(<MediaInfoDialog open onOpenChange={() => {}} onLabelsChange={() => {}} item={{
    id: "photo", filename: "photo.webp", url: "/media/generated/photo.webp",
    category: "generated", source: "upload", type: "image", size: 2048,
    uploadedAt: "2026-01-01T00:00:00Z",
  }} />)
  expect(html).toContain("manager:media.source.upload")
  expect(html).not.toContain("manager:media.category.generated")
})

it("shows visibility, dimensions and a labelled preview for a shared file", () => {
  const html = renderToStaticMarkup(<MediaInfoDialog open onOpenChange={() => {}} onLabelsChange={() => {}} item={{
    id: "photo", filename: "mass-hoch-76b9beec.webp", url: "/media/questions/mass-hoch-76b9beec.webp",
    category: "questions", source: "upload", type: "image", size: 2048,
    uploadedAt: "2026-01-01T00:00:00Z", width: 1600, height: 900, visibility: "global",
  }} />)
  expect(html).toContain("dialog-l")
  expect(html).toContain("manager:media.scope.global")
  expect(html).toContain("1600 × 900 px")
  expect(html).toContain('alt="mass-hoch"')
})

it("names snapshot and design uses and groups hidden references without details", () => {
  const usage = (["assignment", "design", "cover", "restricted", "restricted"] as const).map((kind) => ({
    kind, quizId: "", quizTitle: kind === "restricted" ? "Private" : "Map", questionIndex: 0, questionLabel: "",
  }))
  const html = renderToStaticMarkup(<MediaInfoDialog open onOpenChange={() => {}} onLabelsChange={() => {}} item={{
    id: "map", filename: "map.webp", url: "/media/questions/map.webp", usage,
    category: "questions", source: "upload", type: "image", size: 2048,
    uploadedAt: "2026-01-01T00:00:00Z",
  }} />)
  expect(html).toContain("manager:assignments.listTitle")
  expect(html).toContain("manager:tabs.design")
  expect(html).toContain("quizz:cover.title")
  expect(html.split("manager:media.usage.restricted")).toHaveLength(2)
  expect(html).not.toContain("Private")
})

it("names template uses, with the question only for a question's medium, and survives an unknown kind", () => {
  const render = (kind: string, questionLabel: string) => renderToStaticMarkup(
    <MediaInfoDialog open onOpenChange={() => {}} onLabelsChange={() => {}} item={{
      id: "map", filename: "map.webp", url: "/media/questions/map.webp",
      // A newer server may name kinds this client does not know.
      usage: [{ kind: kind as "template", quizId: "tpl", quizTitle: "Cities", questionIndex: 0, questionLabel }],
      category: "questions", source: "upload", type: "image", size: 2048,
      uploadedAt: "2026-01-01T00:00:00Z",
    }} />,
  )
  const question = render("template", "Where?")
  expect(question).toContain("manager:media.usage.template · Cities")
  expect(question).toContain("manager:media.usage.questionLabel")
  const cover = render("template", "")
  expect(cover).toContain("manager:media.usage.template · Cities")
  expect(cover).not.toContain("manager:media.usage.questionLabel")
  expect(render("future", "Where?")).toContain("Cities")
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

// Mock child components.
vi.mock("./MediaCard", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: () => null,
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

describe("ConfigMedia — workspace", () => {
  it("places one upload action in the header", () => {
    const html = renderToStaticMarkup(<ConfigMedia />)
    expect(html).toContain('data-testid="page-header-action"')
    expect(html.split('data-testid="media-upload-btn"')).toHaveLength(2)
    expect(html).toContain("manager:media.upload")
    expect(html).not.toContain('data-testid="action-footer-compact"')
  })

  it("includes hidden file input for upload picker", () => {
    const html = renderToStaticMarkup(<ConfigMedia />)
    // Verify hidden input is present with correct attributes.
    expect(html).toContain(`accept="${MANAGER_MEDIA_ACCEPT}"`)
    expect(html).not.toContain("video/*")
    expect(html).toMatch(/multiple/)
    expect(html).toMatch(/class="hidden"/)
  })

  it("uses mapped token classes (no hardcoded hex)", () => {
    const html = renderToStaticMarkup(<ConfigMedia />)
    // Verify no hardcoded hex colors in the output.
    expect(html).not.toMatch(/#[0-9a-fA-F]{6}/)
    expect(html).toContain("bg-brand-primary")
  })
})
