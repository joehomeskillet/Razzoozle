import fs from 'fs'
import path from 'path'
import { execSync } from 'child_process'

// Parse CLI arguments
const args = process.argv.slice(2)
let name = ''
let domain = 'console'

for (let i = 0; i < args.length; i++) {
  const arg = args[i]
  if (arg === '--name' || arg === '-n') {
    name = args[++i]
  } else if (arg === '--domain' || arg === '-d' || arg === '--type' || arg === '-t') {
    domain = (args[++i] || 'console').toLowerCase()
  } else if (!arg.startsWith('-') && !name) {
    name = arg
  }
}

// Normalize menu/nav aliases
if (domain === 'nav') domain = 'menu'

if (!name) {
  console.error('Usage: pnpm g:component <Name> [--domain console|question|display|player|menu|manager-tab]')
  console.error('Shortcuts: pnpm g:console <Name>, pnpm g:question <Name>, pnpm g:display <Name>, pnpm g:player <Name>, pnpm g:menu <Name>, pnpm g:manager-tab <Name>')
  process.exit(1)
}

const PascalName = name.charAt(0).toUpperCase() + name.slice(1)

const domainConfig = {
  console: {
    dir: 'packages/web/src/features/manager/components/console',
    template: `import type { ReactNode } from "react"
import StatusBadge from "@/components/StatusBadge"

export interface ${PascalName}Props {
  title: string
  description?: string
  status?: "online" | "offline" | "pending"
  actions?: ReactNode
  children?: ReactNode
}

/**
 * ${PascalName} — 100% Token-compliant Admin Console component.
 * Scaffolded via \`pnpm g:console ${PascalName}\`.
 */
export function ${PascalName}({
  title,
  description,
  status = "online",
  actions,
  children,
}: ${PascalName}Props) {
  return (
    <section className="rounded-xl border border-line bg-surface-2 p-5 shadow-sm">
      <header className="flex items-center justify-between gap-4 border-b border-line pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-ink">{title}</h3>
            {status && <StatusBadge status={status} />}
          </div>
          {description && (
            <p className="text-sm text-ink-subtle">{description}</p>
          )}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </header>

      <div className="mt-4 text-sm text-ink-medium">
        {children || <p className="italic text-ink-faint">No content provided.</p>}
      </div>
    </section>
  )
}

export default ${PascalName}
`,
    test: `import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ${PascalName} } from "../${PascalName}"

describe("${PascalName} (Console)", () => {
  it("renders title and status badge with token styling", () => {
    render(<${PascalName} title="Admin Panel" status="online" />)
    expect(screen.getByText("Admin Panel")).toBeDefined()
    expect(screen.getByText("online")).toBeDefined()
  })
})
`
  },

  menu: {
    dir: 'packages/web/src/components/manager',
    template: `import { useState, useRef } from "react"

export interface MenuItem {
  id: string
  label: string
  icon?: React.ReactNode
  onClick?: () => void
  active?: boolean
  danger?: boolean
}

export interface ${PascalName}Props {
  items: MenuItem[]
  triggerLabel?: string
}

/**
 * ${PascalName} — 100% Token-compliant Admin Navigation/Overflow Menu component.
 * Scaffolded via \`pnpm g:menu ${PascalName}\`.
 */
export function ${PascalName}({ items, triggerLabel = "Menu" }: ${PascalName}Props) {
  const [isOpen, setIsOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  return (
    <div className="relative inline-block text-left" ref={menuRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm font-semibold text-ink hover:bg-surface-3 active:bg-surface-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
      >
        <span>{triggerLabel}</span>
      </button>

      {isOpen && (
        <div className="absolute right-0 z-50 mt-2 w-56 origin-top-right rounded-lg border border-line bg-surface-2 p-1.5 shadow-lg ring-1 ring-black/5 focus:outline-none">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                item.onClick?.()
                setIsOpen(false)
              }}
              className={\`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors \${
                item.danger
                  ? "text-state-wrong hover:bg-state-wrong-soft"
                  : item.active
                    ? "bg-accent-tint text-accent-contrast font-semibold"
                    : "text-ink hover:bg-surface-3"
              }\`}
            >
              {item.icon && <span className="size-4 shrink-0">{item.icon}</span>}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default ${PascalName}
`,
    test: `import { render, screen, fireEvent } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { ${PascalName} } from "../${PascalName}"

describe("${PascalName} (Admin Menu)", () => {
  it("renders trigger and opens menu items when clicked", () => {
    const handleClick = vi.fn()
    const items = [
      { id: "edit", label: "Edit Item", onClick: handleClick },
      { id: "delete", label: "Delete Item", danger: true },
    ]

    render(<${PascalName} triggerLabel="Options" items={items} />)

    const trigger = screen.getByText("Options")
    expect(trigger).toBeDefined()

    fireEvent.click(trigger)
    expect(screen.getByText("Edit Item")).toBeDefined()

    fireEvent.click(screen.getByText("Edit Item"))
    expect(handleClick).toHaveBeenCalledOnce()
  })
})
`
  },

  question: {
    dir: 'packages/web/src/features/game/components/answers',
    template: `import type { ReactNode } from "react"

export interface ${PascalName}Props {
  label: string
  index?: 0 | 1 | 2 | 3
  isCorrect?: boolean
  isRevealed?: boolean
  onSelect?: () => void
}

/**
 * ${PascalName} — 100% Token-compliant Question/Answer Tile component.
 * Scaffolded via \`pnpm g:question ${PascalName}\`.
 */
export function ${PascalName}({
  label,
  index = 0,
  isCorrect,
  isRevealed = false,
  onSelect,
}: ${PascalName}Props) {
  const answerColorClasses = [
    "bg-answer-1",
    "bg-answer-2",
    "bg-answer-3",
    "bg-answer-4",
  ]
  const bgClass = isRevealed
    ? isCorrect
      ? "bg-state-correct text-white"
      : "bg-state-wrong text-white"
    : \`\${answerColorClasses[index]} text-answer-text\`

  return (
    <button
      type="button"
      onClick={onSelect}
      className={\`flex min-h-16 w-full items-center justify-between rounded-[var(--radius-theme)] border border-[var(--border-hairline)] px-5 py-4 font-bold transition-transform active:scale-[0.98] \${bgClass}\`}
    >
      <span className="text-lg">{label}</span>
    </button>
  )
}

export default ${PascalName}
`,
    test: `import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ${PascalName} } from "../${PascalName}"

describe("${PascalName} (Question/Answer)", () => {
  it("renders answer label cleanly with theme tokens", () => {
    render(<${PascalName} label="Sample Answer Option" index={0} />)
    expect(screen.getByText("Sample Answer Option")).toBeDefined()
  })
})
`
  },

  display: {
    dir: 'packages/web/src/features/game/components/display',
    template: `import type { ReactNode } from "react"

export interface ${PascalName}Props {
  title: string
  subtitle?: string
  children?: ReactNode
}

/**
 * ${PascalName} — Kiosk Beamer/TV Display component (fullscreen 16:9 stage).
 * Scaffolded via \`pnpm g:display ${PascalName}\`.
 */
export function ${PascalName}({ title, subtitle, children }: ${PascalName}Props) {
  return (
    <div className="display-stage flex flex-col items-center justify-center p-8 text-center">
      <h1 className="text-[6vh] font-extrabold tracking-tight text-ink">{title}</h1>
      {subtitle && (
        <p className="mt-4 text-[3vh] font-medium text-ink-subtle">{subtitle}</p>
      )}
      <div className="mt-8 w-full max-w-4xl">{children}</div>
    </div>
  )
}

export default ${PascalName}
`,
    test: `import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ${PascalName} } from "../${PascalName}"

describe("${PascalName} (Display/Kiosk)", () => {
  it("renders kiosk stage presentation title", () => {
    render(<${PascalName} title="Beamer Stage Title" />)
    expect(screen.getByText("Beamer Stage Title")).toBeDefined()
  })
})
`
  },

  player: {
    dir: 'packages/web/src/features/game/components/player',
    template: `import type { ReactNode } from "react"

export interface ${PascalName}Props {
  title: string
  children?: ReactNode
}

/**
 * ${PascalName} — Mobile Phone Player Client component (Portrait Viewports).
 * Scaffolded via \`pnpm g:player ${PascalName}\`.
 */
export function ${PascalName}({ title, children }: ${PascalName}Props) {
  return (
    <div className="flex w-full flex-col items-center justify-between gap-4 p-4">
      <header className="w-full text-center">
        <h2 className="text-xl font-bold text-ink">{title}</h2>
      </header>
      <main className="w-full flex-1">{children}</main>
    </div>
  )
}

export default ${PascalName}
`,
    test: `import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ${PascalName} } from "../${PascalName}"

describe("${PascalName} (Player Client)", () => {
  it("renders player component header", () => {
    render(<${PascalName} title="Player Screen" />)
    expect(screen.getByText("Player Screen")).toBeDefined()
  })
})
`
  },

  "manager-tab": {
    dir: 'packages/web/src/features/manager/components/configurations',
    template: `import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import type { CompactIconBarAction } from "@razzoozle/web/components/ui"

export interface ${PascalName}Props {
  title: string
  children?: ReactNode
}

/**
 * ${PascalName} — Manager Configuration Tab with ActionFooterCompact.
 * Scaffolded via \`pnpm g:manager-tab ${PascalName}\`.
 *
 * **ActionFooterPolicy Contract (AF-Mandatory, Lead-Decision 2026-08-02):**
 * This component renders an ActionFooterCompact footer. The footer is REQUIRED
 * in all manager tabs for consistent UX. Register this component's \`TabDef\`
 * manually in \`configurations/index.tsx\` (\`BUILTIN_TABS\`) with:
 * \`\`\`
 * actionFooter: "required",
 * actionFooterVariant: "compact",
 * \`\`\`
 */
export function ${PascalName}({ title, children }: ${PascalName}Props) {
  const { t } = useTranslation()

  const actions: CompactIconBarAction[] = [
    {
      key: "primary",
      iconName: "Create",
      intent: "primary",
      label: t("manager:common.create", { defaultValue: "Create" }),
      onClick: () => {
        // TODO: Implement action handler
      },
    },
  ]

  return (
    <div className="flex flex-col h-full">
      <header className="p-4 border-b border-line">
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
      </header>

      <main className="flex-1 overflow-auto p-4">
        {children || (
          <p className="text-sm text-ink-subtle">
            Content placeholder. Replace with your tab content.
          </p>
        )}
      </main>

      <ActionFooterCompact instanceId="${PascalName.toLowerCase()}" actions={actions} />
    </div>
  )
}

export default ${PascalName}
`,
    test: `import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { ${PascalName} } from "../${PascalName}"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key,
  }),
}))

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

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom")
  return {
    ...actual,
    createPortal: (children: ReactNode) => children,
  }
})

describe("${PascalName} (Manager Tab)", () => {
  it("renders title and ActionFooterCompact with placeholder action", () => {
    const html = renderToStaticMarkup(
      <${PascalName} title="Test Tab">Test Content</${PascalName}>
    )

    expect(html).toContain("Test Tab")
    expect(html).toContain("Test Content")
    expect(html).toContain("ActionFooterCompact")
    expect(html).toContain("Create")
  })
})
`
  }
}

const config = domainConfig[domain] || domainConfig.console
const targetDir = path.resolve(config.dir)
const compFile = path.join(targetDir, `${PascalName}.tsx`)
const testDir = path.join(targetDir, '__tests__')
const testFile = path.join(testDir, `${PascalName}.test.tsx`)

if (!fs.existsSync(targetDir)) {
  fs.mkdirSync(targetDir, { recursive: true })
}

if (!fs.existsSync(testDir)) {
  fs.mkdirSync(testDir, { recursive: true })
}

fs.writeFileSync(compFile, config.template, 'utf-8')
fs.writeFileSync(testFile, config.test, 'utf-8')

console.log(`\x1b[32m✔ Scaffolded [${domain.toUpperCase()}] component:\x1b[0m ${compFile}`)
console.log(`\x1b[32m✔ Scaffolded Vitest test file:\x1b[0m ${testFile}`)

// Self-Healing AST Loop: Automatically run design token & AST linters in --fix mode
try {
  console.log(`\x1b[36m⚡ Running Self-Healing AST Loop on scaffolded files...\x1b[0m`)
  execSync('node scripts/lint-design-tokens.mjs --fix', { stdio: 'inherit' })
  execSync('node scripts/ast-grep-tokens.mjs --fix', { stdio: 'inherit' })
  console.log(`\x1b[32m✔ Self-Healing AST Loop complete: Component is 100% token-compliant!\x1b[0m`)
} catch (e) {
  console.warn(`\x1b[33m⚠ Self-Healing AST loop warning:\x1b[0m ${e.message}`)
}
