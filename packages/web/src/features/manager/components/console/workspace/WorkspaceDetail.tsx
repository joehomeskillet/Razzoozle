import Button from "@razzoozle/web/components/Button"
import { CharacterArt } from "@razzoozle/web/features/characters/CharacterArt"
import { duoRatio } from "@razzoozle/web/features/characters/art/duo"
import clsx from "clsx"
import type { ReactNode } from "react"
import type { WorkspaceAction } from "./WorkspacePage"

export interface WorkspaceDetailProps {
  title: ReactNode
  eyebrow?: ReactNode
  meta?: ReactNode
  /** Full-width cover or a small decorative figure beside the title. */
  cover?: ReactNode
  figure?: string
  children?: ReactNode
  facts?: readonly { label: string; value: ReactNode }[]
  primary?: WorkspaceAction & { tone?: "yellow" | "ink" }
  secondary?: readonly WorkspaceAction[]
  extraActions?: ReactNode
  /** Ask for confirmation in the caller, bound to the original ID. */
  danger?: WorkspaceAction
}

export function WorkspaceDetail({ title, eyebrow, meta, cover, figure, children, facts, primary, secondary, extraActions, danger }: WorkspaceDetailProps) {
  const action = ({ icon: Icon, label, disabled, testId, onClick }: WorkspaceAction, kind: "yellow" | "ink" | "secondary" | "danger") => (
    <Button key={label} type="button" disabled={disabled} data-testid={testId} onClick={event => onClick(event.currentTarget)}
      variant={kind === "ink" ? "primary" : "ghost"}
      className={clsx("max-w-full rounded-sm wrap-anywhere",
        kind === "yellow" && "workspace-yellow w-full text-ink",
        kind === "ink" && "w-full",
        (kind === "secondary" || kind === "danger") && "text-sm underline decoration-2 underline-offset-4",
        kind === "danger" && "text-status-offline-text hover:bg-status-offline-bg",
      )}>
      {Icon && <Icon aria-hidden />}
      {label}
    </Button>
  )
  return (
    <section className="workspace-detail min-w-0 rounded-sm border-2 border-ink bg-surface wrap-anywhere text-ink">
      {cover}
      <header className={clsx("flex items-end gap-2 px-4", cover ? "bg-surface" : "bg-accent-tint")}>
        <div className="min-w-0 flex-1 py-4">
          {eyebrow && <div className="mb-1 text-sm font-semibold text-ink-subtle">{eyebrow}</div>}
          <h2 className="text-xl leading-7 font-bold">{title}</h2>
          {meta && <div className="mt-1 text-sm text-ink-subtle">{meta}</div>}
        </div>
        {!cover && figure && <CharacterArt src={figure} ratio={duoRatio} className="w-1/3 object-contain" />}
      </header>
      <div className="flex flex-col gap-3 p-4 text-sm">
        {children}
        {!!facts?.length && (
          <dl className="divide-y divide-line">
            {facts.map(({ label, value }) => (
              <div key={label} className="flex flex-wrap items-center justify-between gap-x-3 py-2">
                <dt className="text-ink-subtle">{label}</dt>
                <dd className="min-w-0 font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {primary && action(primary, primary.tone ?? "ink")}
        {(secondary?.length || extraActions || danger) ? (
          <div className="flex flex-wrap justify-center">
            {secondary?.map(item => action(item, "secondary"))}
            {extraActions}
            {danger && action(danger, "danger")}
          </div>
        ) : null}
      </div>
    </section>
  )
}
