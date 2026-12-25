import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import Configurations from "@razzoozle/web/features/manager/components/configurations"
import {
  BUILTIN_TAB_RULES,
  isTabAllowed,
  resolveDefaultManagerTab,
  oldToNewTabKeyMap,
} from "@razzoozle/web/features/manager/components/configurations/tabRules"
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"

const ManagerConfigPage = () => {
  const { setGameId, setInviteCode, setStatus, patchQuizzLabels, config } =
    useManagerStore()
  const navigate = useNavigate()

  // #145: patch config.quizz in the store directly on the assign/remove ack —
  // the source of truth for `Configurations`' `data` prop — instead of a
  // component-local copy that a view remount (tab switch) racing ahead of the
  // next CONFIG refresh could silently drop back to the stale value.
  useEvent(EVENTS.LABEL.ASSIGNED, ({ entityType, entityId, labelIds }) => {
    if (entityType === "quizz") {
      patchQuizzLabels(entityId, labelIds)
    }
  })

  useEvent(EVENTS.MANAGER.GAME_CREATED, ({ gameId, inviteCode }) => {
    setGameId(gameId)
    setInviteCode(inviteCode)
    setStatus(STATUS.SHOW_ROOM, {
      text: "game:waitingForPlayers",
      inviteCode,
    })
    navigate({ to: "/party/manager/$gameId", params: { gameId } })
  })

  // Connection, config bootstrap, and the unauthorized bounce are owned by the
  // parent `/manager/config` layout, which only renders this outlet once config
  // is present. This null-guard is therefore unreachable in practice — it exists
  // to narrow `config` for the `data` prop below.
  if (!config) {
    return null
  }

  return (
    <div className="relative flex h-svh flex-col overflow-hidden">
      <Configurations data={config} />
    </div>
  )
}

export const Route = createFileRoute("/manager/config/$tab")({
  // Auth is enforced on the parent `/manager/config` layout. Here we only soft-
  // validate $tab: known-but-disallowed keys redirect to the first allowed tab.
  // Unregistered keys still match — no 404 — so future
  // plugin tabs (#217) can land without a hard route registry.
  beforeLoad: ({ params }) => {
    const { token, role, config } = useManagerStore.getState()

    if (!token) {
      // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router redirect() is thrown by design
      throw redirect({ to: "/manager", replace: true })
    }

    // Backwards compatibility: redirect old German keys to new English keys
    const newTab = oldToNewTabKeyMap[params.tab]
    if (newTab) {
      // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router redirect() is thrown by design
      throw redirect({
        to: "/manager/config/$tab",
        params: { tab: newTab },
        replace: true,
      })
    }

    // HYDRATION GATE: only validate tab permissions once store is hydrated
    if (!config) {
      // Config not yet loaded from server — pass through and let component handle loading
      return
    }

    // Unregistered → allow through (no 404).
    const tab = BUILTIN_TAB_RULES.find(({ key }) => key === params.tab)
    if (!tab) {
      return
    }

    const gateOpts = {
      devMode: Boolean(config?.devMode),
      klassenEnabled: Boolean(config?.klassenEnabled ?? false),
      role: role ?? "user",
    }
    if (isTabAllowed(tab, gateOpts)) {
      return
    }

    const fallback = resolveDefaultManagerTab({
      devMode: config?.devMode,
      klassenEnabled: config?.klassenEnabled,
      role,
    })
    // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router redirect() is thrown by design
    throw redirect({
      to: "/manager/config/$tab",
      params: { tab: fallback },
      replace: true,
    })
  },
  component: ManagerConfigPage,
})
