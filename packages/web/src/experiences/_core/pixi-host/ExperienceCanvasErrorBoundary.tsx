/**
 * Narrow error boundary (CORE-4): catches render failures around the canvas
 * subtree and shows the experience's static fallback without navigating
 * away. Extracted from GardenBattleCanvasHost's `GardenCanvasErrorBoundary`.
 */

import { Component, type ErrorInfo, type ReactNode } from "react"

interface ExperienceCanvasErrorBoundaryProps {
  children: ReactNode
  onError?: (error: Error) => void
  fallback: ReactNode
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
      return this.props.fallback
    }
    return this.props.children
  }
}
