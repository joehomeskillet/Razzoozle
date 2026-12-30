import { RouterProvider, useRouterState, type AnyRouter } from "@tanstack/react-router"
import Toaster, { toastPlacement } from "./Toaster"

/** Same placement main.tsx and the console acceptance test share. */
export function AppToaster({ router }: { router: AnyRouter }) {
  const placement = useRouterState({
    router,
    select: (state) => toastPlacement(state.location.pathname),
  })
  return <Toaster placement={placement} />
}

export function RouterWithToaster({ router }: { router: AnyRouter }) {
  return (
    <>
      <RouterProvider router={router} />
      <AppToaster router={router} />
    </>
  )
}
