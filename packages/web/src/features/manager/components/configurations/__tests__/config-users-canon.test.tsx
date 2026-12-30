// Regression tests pinning the ConfigUsers card canon, test-ids and
// self-guards that the WP 191 structural extraction (commit c00052715)
// silently regressed and that commits 350e1c23c/c69962925/ac722d4c4/
// 7905d5b90 restored (issue 499). Locks:
// 1. UserManagementList wraps rows in the shared `rowListClass`: one surface
//    with lines, no cards and no gaps.
// 2. `user-select-<id>` test-id per row (e2e/stagehand/admin-self-delete-
//    guard.spec.ts:180 hangs off it).
// 3. The two distinct EmptyState copies (no-matches vs. truly-empty) stay
//    distinguishable.
// 4. Self-guard: copy/deactivate/delete are disabled for the logged-in
//    user's own row, and NOT disabled for anyone else's.
// 5. busy=true disables the mutating row actions.
// 6. Actions render as inline icon-buttons (ListRow's action cluster), not
//    exclusively inside the (closed-by-default) overflow menu.
//
// NOTE: vitest env is 'node' (no jsdom) — same renderToStaticMarkup + real
// i18next pattern as checkbox-in-listrow.test.tsx. `users-search` /
// `users-select-all` (ConfigUsers-level) are intentionally NOT covered here:
// rendering ConfigUsers needs the zustand manager store + router + toast
// mocks for state that this regression never touched (the c00052715 bug was
// scoped to the list/row canon and self-guards, not the filter bar), so the
// mocking cost isn't worth it for this test file.

import { rowListClass } from "@razzoozle/web/features/manager/components/console/rowStyles"
import { createInstance } from "i18next"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, describe, expect, it, vi } from "vitest"

import { createDomDocument, type DomElement, flushAct } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import commonDe from "@razzoozle/web/locales/de/common.json"

import UserManagementList from "../users/UserManagementList"
import UserManagementRow from "../users/UserManagementRow"
import type { ManagedUser } from "../users/userManagementApi"

const renderWithI18n = async (component: React.ReactNode) => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["manager", "common"],
    resources: {
      de: {
        manager: managerDe,
        common: commonDe,
      },
    },
  })

  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>{component}</I18nextProvider>,
  )
}

const makeUser = (overrides: Partial<ManagedUser> = {}): ManagedUser => ({
  id: 1,
  username: "alice",
  role: "user",
  active: true,
  created_at: "2024-01-01",
  ...overrides,
})

const noop = () => {}
const noopSelection = { isSelected: () => false, toggle: noop }

// react-dom/server only emits `disabled=""` when the prop is truthy (verified
// against the project's own react-dom/server output) — the Tailwind class
// `disabled:opacity-60` is present on every button regardless of state, so a
// plain `.includes("disabled")` would false-positive on every row.
const buttonTags = (markup: string) => markup.match(/<button[^>]*>/g) ?? []
const findButtonByAriaLabel = (markup: string, label: string) =>
  buttonTags(markup).find((tag) => tag.includes(`aria-label="${label}"`))
const isDisabled = (tag: string | undefined) => Boolean(tag?.includes('disabled=""'))

const descendants = (node: DomElement): DomElement[] =>
  node.children
    .filter((child): child is DomElement => !!child && typeof child === "object" && "tagName" in child)
    .flatMap((child) => [child, ...descendants(child)])

const propsOf = (node: DomElement) => {
  const key = Object.keys(node).find((name) => name.startsWith("__reactProps$"))!
  return Reflect.get(node, key) as { onClick?: () => void }
}

async function openUserMenu(component: React.ReactNode) {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["manager", "common"],
    resources: { de: { manager: managerDe, common: commonDe } },
  })
  const doc = createDomDocument()
  const createElement = doc.createElement
  doc.createElement = (tag) => {
    const node = createElement(tag)
    Object.defineProperty(node, "parentElement", { get: () => node.parentNode })
    return Object.assign(node, {
      contains: (target: unknown) => node === target || descendants(node).some((child) => child === target),
      closest: () => null,
      querySelectorAll: () => [],
      focus: () => {},
      getClientRects: () => [{ top: 100, bottom: 144, left: 100, right: 144 }],
      getBoundingClientRect: () => ({ top: 100, bottom: 144, left: 100, right: 144 }),
      scrollHeight: 132,
      offsetHeight: 134,
      clientHeight: 132,
      offsetWidth: 180,
      clientTop: 1,
      clientLeft: 1,
      scrollTop: 0,
      scrollLeft: 0,
    })
  }
  Object.assign(doc, {
    createElementNS: (_ns: string, tag: string) => doc.createElement(tag),
    createTextNode: (value: string) => ({ nodeType: 3, nodeValue: value }),
  })
  Object.assign(doc.defaultView, { innerWidth: 1024, innerHeight: 768 })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("getComputedStyle", () => ({ overflowY: "visible" }))

  const host = doc.createElement("div")
  doc.body.appendChild(host)
  const root = createRoot(host as unknown as HTMLElement)
  await flushAct(() => root.render(<I18nextProvider i18n={i18n}>{component}</I18nextProvider>))
  const trigger = descendants(host).find((node) => node.getAttribute("aria-haspopup") === "menu")!
  act(() => propsOf(trigger).onClick?.())
  const buttons = descendants(doc.body).filter((node) => node.tagName === "BUTTON")
  return {
    buttons,
    cleanup: async () => {
      await flushAct(() => root.unmount())
      vi.unstubAllGlobals()
    },
  }
}

afterEach(() => vi.unstubAllGlobals())

describe("UserManagementList — list container canon (issue 499)", () => {
  it("wraps rows in the shared list surface, never in cards", async () => {
    const users = [makeUser({ id: 1, username: "alice" }), makeUser({ id: 2, username: "bob" })]
    const markup = await renderWithI18n(
      <UserManagementList
        loading={false}
        hasAnyUsers
        filteredUsers={users}
        selection={noopSelection}
        pendingId={null}
        busy={false}
        currentUsername={null}
        onToggleActive={noop}
        onCopyUser={noop}
        onOpenResetPassword={noop}
        onOpenDelete={noop}
      />,
    )

    expect(markup).toContain(rowListClass)
    expect(markup).not.toContain("space-y")
    expect(markup).not.toContain("rounded-theme")
  })

  it("renders a user-select-<id> test-id per row", async () => {
    const users = [makeUser({ id: 7, username: "carol" }), makeUser({ id: 8, username: "dave" })]
    const markup = await renderWithI18n(
      <UserManagementList
        loading={false}
        hasAnyUsers
        filteredUsers={users}
        selection={noopSelection}
        pendingId={null}
        busy={false}
        currentUsername={null}
        onToggleActive={noop}
        onCopyUser={noop}
        onOpenResetPassword={noop}
        onOpenDelete={noop}
      />,
    )

    expect(markup).toContain('data-testid="user-select-7"')
    expect(markup).toContain('data-testid="user-select-8"')
  })
})

describe("UserManagementList — two-state EmptyState (issue 499)", () => {
  it("shows the no-matches copy when users exist but the filter yields none", async () => {
    const markup = await renderWithI18n(
      <UserManagementList
        loading={false}
        hasAnyUsers
        filteredUsers={[]}
        selection={noopSelection}
        pendingId={null}
        busy={false}
        currentUsername={null}
        onToggleActive={noop}
        onCopyUser={noop}
        onOpenResetPassword={noop}
        onOpenDelete={noop}
      />,
    )

    expect(markup).toContain(managerDe.users.noMatchesHeadline)
    expect(markup).not.toContain(managerDe.users.emptyHeadline)
  })

  it("shows the truly-empty copy when there are no users at all", async () => {
    const markup = await renderWithI18n(
      <UserManagementList
        loading={false}
        hasAnyUsers={false}
        filteredUsers={[]}
        selection={noopSelection}
        pendingId={null}
        busy={false}
        currentUsername={null}
        onToggleActive={noop}
        onCopyUser={noop}
        onOpenResetPassword={noop}
        onOpenDelete={noop}
      />,
    )

    expect(markup).toContain(managerDe.users.emptyHeadline)
    expect(markup).not.toContain(managerDe.users.noMatchesHeadline)
  })
})

describe("UserManagementRow — self-guard (issue 499)", () => {
  it("disables copy, deactivate and delete inside the overflow menu for the logged-in user's own row", async () => {
    const self = makeUser({ id: 1, username: "alice", active: true })
    const { buttons, cleanup } = await openUserMenu(
      <UserManagementRow
        user={self}
        isSelected={false}
        onToggleSelect={noop}
        isPending={false}
        busy={false}
        currentUsername="alice"
        onToggleActive={noop}
        onCopyUser={noop}
        onOpenResetPassword={noop}
        onOpenDelete={noop}
      />,
    )
    try {
      const findBtn = (label: string) => buttons.find((b) => b.getAttribute("aria-label") === label)
      const copyBtn = findBtn(managerDe.users.cannot_copy_self)
      expect(copyBtn, "copy button (self)").toBeDefined()
      expect(copyBtn?.hasAttribute("disabled")).toBe(true)

      const toggleBtn = findBtn(managerDe.users.cannot_deactivate_self)
      expect(toggleBtn, "deactivate button (self)").toBeDefined()
      expect(toggleBtn?.hasAttribute("disabled")).toBe(true)

      const deleteBtn = findBtn(managerDe.users.cannot_delete_self)
      expect(deleteBtn, "delete button (self)").toBeDefined()
      expect(deleteBtn?.hasAttribute("disabled")).toBe(true)

      // Resetting your own password stays inline and is NOT self-guarded.
      const resetBtn = findBtn(managerDe.users.resetPassword)
      expect(resetBtn, "reset-password button (self)").toBeDefined()
      expect(resetBtn?.hasAttribute("disabled")).toBe(false)
    } finally {
      await cleanup()
    }
  })

  it("does not disable copy, deactivate or delete for someone else's row", async () => {
    const other = makeUser({ id: 2, username: "bob", active: true })
    const { buttons, cleanup } = await openUserMenu(
      <UserManagementRow
        user={other}
        isSelected={false}
        onToggleSelect={noop}
        isPending={false}
        busy={false}
        currentUsername="alice"
        onToggleActive={noop}
        onCopyUser={noop}
        onOpenResetPassword={noop}
        onOpenDelete={noop}
      />,
    )
    try {
      const findBtn = (label: string) => buttons.find((b) => b.getAttribute("aria-label") === label)
      const copyBtn = findBtn(managerDe.users.copyUser)
      expect(copyBtn, "copy button (other)").toBeDefined()
      expect(copyBtn?.hasAttribute("disabled")).toBe(false)

      const toggleBtn = findBtn(managerDe.users.disable)
      expect(toggleBtn, "deactivate button (other)").toBeDefined()
      expect(toggleBtn?.hasAttribute("disabled")).toBe(false)

      const deleteBtn = findBtn(managerDe.users.delete)
      expect(deleteBtn, "delete button (other)").toBeDefined()
      expect(deleteBtn?.hasAttribute("disabled")).toBe(false)
    } finally {
      await cleanup()
    }
  })
})

describe("UserManagementRow — ruhige Zeile (M023)", () => {
  const row = (username: string, currentUsername: string) => (
    <UserManagementRow
      user={makeUser({ id: 3, username, active: true })}
      isSelected={false}
      onToggleSelect={noop}
      isPending={false}
      busy={false}
      currentUsername={currentUsername}
      onToggleActive={noop}
      onCopyUser={noop}
      onOpenResetPassword={noop}
      onOpenDelete={noop}
    />
  )
  const classOf = (node: DomElement) =>
    String(Reflect.get(propsOf(node), "className") ?? "")

  it("eigenes Konto: Löschen und Deaktivieren gesperrt mit Grund", async () => {
    const { buttons, cleanup } = await openUserMenu(row("alice", "alice"))
    try {
      for (const reason of [
        managerDe.users.cannot_delete_self,
        managerDe.users.cannot_deactivate_self,
      ]) {
        const button = buttons.find((b) => b.getAttribute("title") === reason)
        expect(button, reason).toBeDefined()
        expect(button?.hasAttribute("disabled")).toBe(true)
      }
    } finally {
      await cleanup()
    }
  })

  it("Deaktivieren ist nicht destructive", async () => {
    const { buttons, cleanup } = await openUserMenu(row("bob", "alice"))
    try {
      const byLabel = (label: string) =>
        buttons.find((b) => b.getAttribute("aria-label") === label)!
      expect(classOf(byLabel(managerDe.users.delete))).toContain("text-status-offline-text")
      expect(classOf(byLabel(managerDe.users.disable))).not.toContain("text-status-offline-text")
    } finally {
      await cleanup()
    }
  })
})

describe("UserManagementRow — busy gating (issue 499)", () => {
  it("disables all mutating row actions while busy=true", async () => {
    const user = makeUser({ id: 9, username: "frank", active: true })
    const { buttons, cleanup } = await openUserMenu(
      <UserManagementRow
        user={user}
        isSelected={false}
        onToggleSelect={noop}
        isPending={false}
        busy
        currentUsername={null}
        onToggleActive={noop}
        onCopyUser={noop}
        onOpenResetPassword={noop}
        onOpenDelete={noop}
      />,
    )
    try {
      for (const label of [
        managerDe.users.copyUser,
        managerDe.users.resetPassword,
        managerDe.users.disable,
        managerDe.users.delete,
      ]) {
        const btn = buttons.find((b) => b.getAttribute("aria-label") === label)
        expect(btn, `button "${label}"`).toBeDefined()
        expect(btn?.hasAttribute("disabled")).toBe(true)
      }
    } finally {
      await cleanup()
    }
  })
})

describe("UserManagementRow — inline and overflow actions", () => {
  it("shows only reset password inline and places copy, toggle and delete in the overflow menu at all widths", async () => {
    const user = makeUser({ id: 5, username: "erin", active: true })
    const markup = await renderWithI18n(
      <UserManagementRow
        user={user}
        isSelected={false}
        onToggleSelect={noop}
        isPending={false}
        busy={false}
        currentUsername={null}
        onToggleActive={noop}
        onCopyUser={noop}
        onOpenResetPassword={noop}
        onOpenDelete={noop}
      />,
    )

    expect(markup).not.toContain('role="menuitem"')
    expect(markup).not.toContain("sm:hidden")
    expect(findButtonByAriaLabel(markup, managerDe.users.resetPassword)).toBeDefined()
    expect(findButtonByAriaLabel(markup, managerDe.quizz.moreActions)).toBeDefined()
    expect(findButtonByAriaLabel(markup, managerDe.users.copyUser)).toBeUndefined()
    expect(findButtonByAriaLabel(markup, managerDe.users.disable)).toBeUndefined()
    expect(findButtonByAriaLabel(markup, managerDe.users.delete)).toBeUndefined()
    expect(isDisabled(findButtonByAriaLabel(markup, managerDe.users.resetPassword))).toBe(false)
  })
})
