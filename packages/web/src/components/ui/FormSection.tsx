import type { ReactNode } from "react"

export interface FormSectionProps {
  /** Section heading text. */
  title: string
  /** Optional muted help text shown under the title. */
  description?: string
  children: ReactNode
  className?: string
}

/**
 * Semantic section block for form layouts. Provides a `<h3>` heading, an
 * optional muted description, and a `space-y-4` content area. The parent owns the gap between groups.
 */
const FormSection = ({
  title,
  description,
  children,
  className,
}: FormSectionProps) => (
  <section className={className}>
    <div className="mb-4 border-b border-line pb-2">
      <h3 className="text-sm font-semibold text-ink wrap-anywhere hyphens-auto text-balance">{title}</h3>
      {description && (
        <p className="mt-1 text-sm text-ink-medium">{description}</p>
      )}
    </div>
    <div className="space-y-4">{children}</div>
  </section>
)

export default FormSection
