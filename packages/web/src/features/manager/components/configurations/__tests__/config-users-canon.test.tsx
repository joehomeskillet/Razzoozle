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
// 4. The self and busy guards now live in the account details. Bulk rows
//    disable the signed-in account, but single selection still opens it.
// NOTE: vitest env is 'node' (no jsdom) — same renderToStaticMarkup + real
// i18next pattern as checkbox-in-listrow.test.tsx. `users-search` /
// `users-select-all` (ConfigUsers-level) are intentionally NOT covered here:
// rendering ConfigUsers needs the zustand manager store + router + toast
// mocks for state that this regression never touched (the c00052715 bug was
// scoped to the list/row canon and self-guards, not the filter bar), so the
// mocking cost isn't worth it for this test file.

import { rowListClass } from "@razzoozle/web/features/manager/components/console/rowStyles"
import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import commonDe from "@razzoozle/web/locales/de/common.json"

import UserManagementList from "../users/UserManagementList"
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

// The actual portal needs a browser. Render both slots here and exercise the
// sheet, focus and selection changes in the manager Playwright tests.
vi.mock("../../console/workspace/WorkspaceSplit", () => ({
  WorkspaceSplit: ({ children, detail }: import("../../console/workspace").WorkspaceSplitProps) =>
    <>{children(() => {})}{detail}</>,
}))

const noop = () => {}
const list = (users: ManagedUser[], overrides: Partial<React.ComponentProps<typeof UserManagementList>> = {}) =>
  renderWithI18n(
    <UserManagementList
      loading={false}
      hasAnyUsers={users.length > 0}
      filteredUsers={users}
      selection={{ isSelected: () => false, toggle: noop }}
      multiple={false}
      selectedUsers={[]}
      onEndSelection={noop}
      onResetFilters={noop}
      busy={false}
      currentUsername="alice"
      onToggleActive={noop}
      onCopyUser={noop}
      onOpenResetPassword={noop}
      onOpenDelete={noop}
      {...overrides}
    >
      {null}
    </UserManagementList>,
  )

// react-dom/server only emits `disabled=""` when the prop is truthy (verified
// against the project's own react-dom/server output) — the Tailwind class
// `disabled:opacity-60` is present on every button regardless of state, so a
// plain `.includes("disabled")` would false-positive on every row.
const buttonFor = (markup: string, label: string) => {
  const button = markup.match(/<button\b[^>]*>[\s\S]*?<\/button>/g)?.find(html => html.includes(label))
  expect(button, label).toBeDefined()
  return button!
}

describe("UserManagementList — list container canon (issue 499)", () => {
  it("keeps a single list surface with a stable test id per row", async () => {
    const markup = await list([makeUser({ id: 7 }), makeUser({ id: 8, username: "bob" })])
    expect(markup).toContain(rowListClass)
    expect(markup).not.toContain("space-y")
    expect(markup).not.toContain("rounded-theme")
    expect(markup).toContain('data-testid="user-select-7"')
    expect(markup).toContain('data-testid="user-select-8"')
  })

  it("distinguishes an empty source from an empty filter and a failed refresh", async () => {
    const empty = await list([])
    expect(empty).toContain(managerDe.users.emptyHeadline)
    expect(empty).not.toContain(managerDe.users.noMatchesHeadline)
    const filtered = await list([], { hasAnyUsers: true })
    expect(filtered).toContain(managerDe.users.noMatchesHeadline)
    expect(filtered).toContain(managerDe.classes.resetFilters)
    expect(filtered).not.toContain(managerDe.users.emptyHeadline)
    const failed = await list([makeUser()], { onRetryLoad: noop })
    expect(failed).toContain(managerDe.users.loadFailed)
    expect(failed).toContain(commonDe.offlinePage.retry)
    expect(failed).not.toContain("alice")
  })

  it("excludes the signed-in account from bulk actions only", async () => {
    const markup = await list([makeUser(), makeUser({ id: 2, username: "bob" })], { multiple: true })
    expect(buttonFor(markup, "alice")).toContain('disabled=""')
    expect(buttonFor(markup, "bob")).not.toContain('disabled=""')
    expect(markup).not.toContain(managerDe.users.resetPassword)
  })

  it.each([
    ["alice", false],
    ["bob", false],
    ["bob", true],
  ] as const)("protects self and busy account actions for %s, busy=%s", async (username, busy) => {
    const markup = await list([makeUser({ username })], { busy })
    expect(buttonFor(markup, username)).not.toContain('disabled=""')
    const { resetPassword, copyUser, disable, delete: remove } = managerDe.users
    for (const label of [resetPassword, copyUser, disable, remove]) {
      expect(buttonFor(markup, label).includes('disabled=""')).toBe(busy || (username === "alice" && label !== resetPassword))
    }
    expect(buttonFor(markup, remove)).toContain("text-status-offline-text")
    expect(buttonFor(markup, disable)).not.toContain("text-status-offline-text")
  })
})
