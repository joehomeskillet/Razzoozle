import { DesignFrame } from "@razzoozle/web/features/manager/components/configurations/theme/DesignFrame"
import { useScene } from "@razzoozle/web/features/theme/scene"
import { createMemoryHistory, createRootRoute, createRoute, createRouter, createFileRoute, Outlet, RouterProvider } from "@tanstack/react-router"
import { useState } from "react"
import { Route as EntryRoute } from "../(auth)/layout"
import { Route as JoinRoute } from "../(auth)/index"
import { ThemedBackdrop } from "../__root"

// The join page is bound to the address "/": its layout, its form and the figures ask the
// router where they are. A router of its own says so, and they are the real ones.
const createJoinRouter = () => {
  const root = createRootRoute({
    component: () => (
      <div>
        <ThemedBackdrop />
        <Outlet />
      </div>
    ),
  })
  const entry = createRoute({ getParentRoute: () => root, id: "(auth)", component: EntryRoute.options.component })
  const join = createRoute({ getParentRoute: () => entry, path: "/", component: JoinRoute.options.component })
  return createRouter({
    routeTree: root.addChildren([entry.addChildren([join])]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  })
}

/** The phone in the design page. Without that page around it, it stays empty. */
const PhoneInDesign = () => {
  const [router] = useState(createJoinRouter)
  useScene("start", "phone")
  return (
    <>
      {/* The figures of this address would stand there a second time. */}
      <style>{"#main>.landscape{display:none}"}</style>
      <DesignFrame surface="phone">
        <RouterProvider router={router as never} />
      </DesignFrame>
    </>
  )
}

export const Route = createFileRoute("/party/design")({
  component: PhoneInDesign,
})
