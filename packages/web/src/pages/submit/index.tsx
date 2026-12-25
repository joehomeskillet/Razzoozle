import SubmitPage from "@razzoozle/web/features/submission/SubmitPage"
import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/submit/")({
  // The link of a teacher. A damaged token stays, so that the server can refuse it.
  validateSearch: ({ token }: Record<string, unknown>): { token?: string } =>
    token === undefined
      ? {}
      : { token: typeof token === "string" || typeof token === "number" ? String(token) : "" },
  component: () => <SubmitPage token={Route.useSearch().token} />,
})
