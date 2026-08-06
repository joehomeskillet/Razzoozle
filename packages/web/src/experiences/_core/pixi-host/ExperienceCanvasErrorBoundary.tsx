/**
 * Narrow error boundary (CORE-4): catches render failures around the canvas
 * subtree and shows the experience's static fallback without navigating
 * away. Extracted from GardenBattleCanvasHost's `GardenCanvasErrorBoundary`.
 */

import { Component, type ErrorInfo, type ReactNode } from "react"

interface ExperienceCanvasErrorBoundaryProps {
  children: ReactNode
  onError?: (error: Error) => void
  /**
   * A plain node renders unchanged. A function is called synchronously with
   * the caught error as part of the SAME render pass that shows the
   * fallback (no waiting on `componentDidCatch` → parent `setState` →
   * re-render), so error-dependent markup (e.g. a "reason" attribute) is
   * correct on the very first paint.
   */
  fallback: ReactNode | ((error: Error | null) => ReactNode)
}

interface ExperienceCanvasErrorBoundaryState {
  error: Error | null
}

export class ExperienceCanvasErrorBoundary extends Component<
  ExperienceCanvasErrorBoundaryProps,
  ExperienceCanvasErrorBoundaryState
> {
  state: ExperienceCanvasErrorBoundaryState = { error: null }

  static getDerivedStateFromError(
    error: Error,
  ): ExperienceCanvasErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    this.props.onError?.(error)
  }

  render(): ReactNode {
    if (this.state.error) {
      return typeof this.props.fallback === "function"
        ? this.props.fallback(this.state.error)
        : this.props.fallback
    }
    return this.props.children
  }
}
