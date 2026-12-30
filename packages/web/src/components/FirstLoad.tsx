import LoadingScreen from "@razzoozle/web/components/LoadingScreen"
import { useRouterState } from "@tanstack/react-router"
import { type ReactElement, type ReactNode, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

/**
 * Fills the page when the first route takes long. A later navigation keeps the
 * old page instead: a pending view would unmount the socket.
 */
const FirstLoad = ({ children }: { children: ReactNode }): ReactElement => {
  const { t } = useTranslation()
  const waiting = useRouterState({ select: (state) => state.matches.length === 0 })
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 500)
    return () => clearTimeout(timer)
  }, [])

  return (
    <>
      {children}
      {waiting && slow && <LoadingScreen text={t("common:loading")} />}
    </>
  )
}

export default FirstLoad
