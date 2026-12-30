import AnimatedErrorPage from "@razzoozle/web/components/AnimatedErrorPage"
import { errorBackPath, PublicErrorNotice } from "@razzoozle/web/components/ErrorPage"
import { useNavigate, useRouterState } from "@tanstack/react-router"

const NotFound = () => {
  const navigate = useNavigate()
  const backTo = useRouterState({ select: ({ location }) => errorBackPath(location.pathname) })
  if (backTo) return <AnimatedErrorPage variant="notFound" backTo={backTo} />

  return <PublicErrorNotice id="notFound" onAction={() => navigate({ to: "/" })} />
}

export default NotFound
