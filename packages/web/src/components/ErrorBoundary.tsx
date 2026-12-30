import AnimatedErrorPage from "@razzoozle/web/components/AnimatedErrorPage"
import { errorBackPath, PublicErrorNotice, type ErrorVariant } from "@razzoozle/web/components/ErrorPage"
import {
  isChunkFailure,
  reloadWhenReachable,
} from "@razzoozle/web/utils/chunkRecovery"
import i18n from "i18next"
import { Component, type ErrorInfo, type ReactNode } from "react"

type Props = {
  children: ReactNode
  // Which animated variant to show when something blows up. Defaults to the
  // calm "generic" bug; pass "server" for paths where a 5xx feel is apt.
  variant?: ErrorVariant
  // A new value ends the error and draws the children again. Unlike a React key
  // it leaves children that work mounted.
  resetKey?: unknown
}

type State = {
  error: Error | null
}

// Top-level safety net for NON-router render errors. The router already has its
// own errorComponent (-> ErrorPage) for route render failures; this class
// component catches anything that slips past it (e.g. a render throw inside a
// provider subtree) so the user sees a recovery action instead of a
// white screen.
//
// Must be a class — getDerivedStateFromError / componentDidCatch have no hooks
// equivalent. Text is resolved via the i18next singleton (not the useTranslation
// hook, which is unavailable in a class) with `common` fallbacks so the page
// reads in the active language even before `errors` loads.
class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }
  private stopReload?: () => void

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // A route or stage that did not load comes back with the connection.
    if (isChunkFailure(error)) {
      this.stopReload?.()
      this.stopReload = reloadWhenReachable()
    }
    // Dev-only: surface the component stack to the console. In production we
    // stay quiet because the error page gives the user a recovery action.
    if (import.meta.env.DEV) {
      console.error("[ErrorBoundary] uncaught render error:", error, info)
    }
  }

  componentDidUpdate(prevProps: Props, prevState: State): void {
    // An error of this very update stays, else a state that never works would loop.
    if (prevState.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  componentWillUnmount(): void {
    this.stopReload?.()
  }

  private handleReset = () => {
    // Clear the boundary, then hard-navigate home. The full navigation gives a
    // clean tree even if app state was corrupted by the error.
    this.setState({ error: null })
    window.location.assign(errorBackPath(window.location.pathname) ?? "/")
  }

  render(): ReactNode {
    const { error } = this.state
    if (error) {
      const backTo = errorBackPath(window.location.pathname)
      if (!backTo) {
        return <PublicErrorNotice id="crash" onAction={() => window.location.reload()} />
      }
      const t = i18n.t.bind(i18n)
      return (
        <AnimatedErrorPage
          variant={this.props.variant ?? "generic"}
          title={t(["errors:route.title", "common:networkError"])}
          description={t(["errors:route.description", "common:bootFailure"])}
          detail={error.message || undefined}
          onBack={this.handleReset}
          backTo={backTo}
        />
      )
    }

    return this.props.children
  }
}

export default ErrorBoundary
