import SubmitPage from "@razzoozle/web/features/submission/SubmitPage"
import { createFileRoute, redirect, useLocation, useRouter } from "@tanstack/react-router"

declare module "@tanstack/react-router" {
  interface HistoryState {
    submitToken?: string
    submitStep?: number
  }
}

const SubmitRoute = () => {
  const { history } = useRouter()
  const { submitToken } = useLocation().state
  // Another link in the same tab starts a new form.
  return <SubmitPage key={submitToken} token={submitToken} history={history} />
}

export const Route = createFileRoute("/submit/")({
  // Links from before the fragment. A damaged token stays, so that the server can refuse it.
  validateSearch: ({ token }: Record<string, unknown>): { token?: string } =>
    token === undefined
      ? {}
      : { token: typeof token === "string" || typeof token === "number" ? String(token) : "" },
  beforeLoad: ({ location, search }) => {
    const submitToken = new URLSearchParams(location.hash).get("token") ?? search.token
    if (submitToken === undefined) return
    // Clean the visible address. The history entry keeps the token for a reload.
    // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router redirect() is thrown by design
    throw redirect({ to: "/submit", replace: true, state: { submitToken } })
  },
  component: SubmitRoute,
})
