import { EVENTS } from "@razzoozle/common/constants"
import Background from "@razzoozle/web/components/Background"
import Loader from "@razzoozle/web/components/Loader"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useManagerConfig } from "@razzoozle/web/features/manager/hooks/useManagerConfig"
import {
  createFileRoute,
  Outlet,
  redirect,
  useMatch,
  useNavigate,
  useRouter,
} from "@tanstack/react-router"
import { useTranslation } from "react-i18next"

/**
 * Layout + bare-path redirect for `/manager/config`.
 *
 * - Auth guard: no token → `/manager` (carrying the intended path as `redirect`
 *   so login can send the manager back here instead of the bare dashboard).
 * - Exact `/manager/config` (no $tab) → last valid localStorage tab or first
 *   allowed tab under current role/config gates
 * - Child `/manager/config/$tab` renders via `<Outlet />`
 *
 * Config bootstrap: a hard load / deep-link of `/manager/config/<tab>`
 * authenticates via the sessionStorage token carried in the socket handshake,
 * but the manager store's `config` is in-memory only and starts null on every
 * fresh page load. Nothing on this route used to fetch it, so the child bounced
 * to `/manager`, which then redirected to the *bare* dashboard — discarding the
 * intended $tab and landing on "play". The shared config hook loads config in
 * place so deep-links keep their tab.
 */
const ManagerConfigLayout = () => {
  const navigate = useNavigate()
  const router = useRouter()
  const { t } = useTranslation()

  // Expired/invalid token: the server denies GET_CONFIG with UNAUTHORIZED. Only
  // then bounce to the login page — a healthy session never reaches this.
  // Only quiz editors name their requests, so a refusal that names one answers
  // the save of an editor that was already left. The login leads back to the
  // tab. Several requests may be refused at once; the first one navigates.
  useEvent(EVENTS.MANAGER.UNAUTHORIZED, (data?: { requestId?: string }) => {
    if (data?.requestId !== undefined) return
    const { pathname, href } = router.latestLocation
    if (!pathname.startsWith("/manager/config")) return
    navigate({ to: "/manager", search: { redirect: href }, replace: true })
  })

  const activeTab = useMatch({
    from: "/manager/config/$tab",
    shouldThrow: false,
    select: (match) => match.params.tab,
  })
  const { config, isConnected } = useManagerConfig(activeTab)
  if (!config) {
    return (
      <Background plain>
        <Loader className="h-23" />
      </Background>
    )
  }

  return (
    <>
      {!isConnected && (
        <div role="status" className="fixed inset-x-0 top-0 z-40 bg-status-pending-bg px-3 py-1 text-center text-sm text-status-pending-text">
          {t("quizz:editor.offline")}
        </div>
      )}
      <Outlet />
    </>
  )
}

export const Route = createFileRoute("/manager/config")({
  beforeLoad: async ({ location }) => {
    const { token, role, config } = useManagerStore.getState()

    if (!token) {
      // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router redirect() is thrown by design
      throw redirect({
        to: "/manager",
        search: { redirect: location.href },
        replace: true,
      })
    }

    // Bare path only — child `$tab` paths keep their param.
    const path = location.pathname.replace(/\/+$/, "") || "/"
    if (path === "/manager/config") {
      const { resolveDefaultManagerTab } =
        await import("@razzoozle/web/features/manager/components/configurations/tabRules")
      const tab = resolveDefaultManagerTab({
        devMode: config?.devMode,
        klassenEnabled: config?.klassenEnabled,
        role,
      })
      // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router redirect() is thrown by design
      throw redirect({
        to: "/manager/config/$tab",
        params: { tab },
        search: true,
        replace: true,
      })
    }
  },
  component: ManagerConfigLayout,
})
