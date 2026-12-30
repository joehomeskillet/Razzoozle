import * as Dropdown from "@radix-ui/react-dropdown-menu"
import Button from "@razzoozle/web/components/Button"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { ChevronDown } from "lucide-react"
import { useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const rejectionReasons = ["duplicate", "unclear", "wrongSolution", "doesNotFit"] as const

type Props = {
  disabled: boolean
  onReject: (_reason?: string) => void
} & ({
  label: string
  onOpen: (_opener: HTMLButtonElement | null) => void
  onOther: () => void
} | {
  custom: boolean
  subtitle: string
  onDismiss: (_event: Event) => void
  onClose: () => void
})

export function RejectMenu(props: Props) {
  const { disabled, onReject } = props
  const { t } = useTranslation()
  const titleId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const openingDialog = useRef(false)
  const [reason, setReason] = useState("custom" in props && props.custom ? "" : undefined)
  const trimmed = reason?.trim() ?? ""
  const valid = !!trimmed && Array.from(trimmed).length <= 500 && !trimmed.includes("\0")

  if ("label" in props) {
    return (
      <Dropdown.Root modal={false} onOpenChange={(open) => {
        if (open) {
          openingDialog.current = false
          props.onOpen(trigger.current)
        }
      }}>
        <Dropdown.Trigger asChild>
          <Button ref={trigger} type="button" variant="secondary" disabled={disabled}>
            {props.label}<ChevronDown aria-hidden />
          </Button>
        </Dropdown.Trigger>
        <Dropdown.Portal>
          <Dropdown.Content
            align="end" sideOffset={4}
            className="console-shell z-40 max-w-64 rounded-theme border border-line bg-surface p-1 shadow-flat"
            onCloseAutoFocus={(event) => {
              if (openingDialog.current) event.preventDefault()
            }}
          >
            <p className="px-3 py-2 text-sm text-ink-subtle">{t("manager:submissions.rejectPrivate")}</p>
            {rejectionReasons.map((key) => (
              <Dropdown.Item key={key} disabled={disabled} className="flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-ink outline-none data-highlighted:bg-surface-2"
                onSelect={() => onReject(t("manager:submissions.reasons." + key))}>
                {t("manager:submissions.reasons." + key)}
              </Dropdown.Item>
            ))}
            <Dropdown.Item disabled={disabled} className="flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-ink outline-none data-highlighted:bg-surface-2"
              onSelect={() => {
                openingDialog.current = true
                props.onOther()
              }}>
              {t("manager:submissions.reasons.other")}
            </Dropdown.Item>
            <Dropdown.Item disabled={disabled} className="flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-ink outline-none data-highlighted:bg-surface-2"
              onSelect={() => onReject()}>
              {t("manager:submissions.reasons.none")}
            </Dropdown.Item>
          </Dropdown.Content>
        </Dropdown.Portal>
      </Dropdown.Root>
    )
  }

  const cancel = () => {
    if (props.custom) props.onClose()
    else setReason(undefined)
  }

  return (
    <DialogPanel
      open
      onOpenChange={(open) => { if (!open) props.onClose() }}
      onCloseAutoFocus={props.onDismiss}
      titleId={titleId}
      title={t("manager:submissions.rejectTitle")}
      subtitle={props.subtitle}
      size="s"
    >
      {reason === undefined ? (
        <div className="mt-3 flex flex-col gap-2">
          <p className="mb-1 text-ink-subtle">{t("manager:submissions.rejectPrivate")}</p>
          {rejectionReasons.map((key) => (
            <Button key={key} type="button" variant="secondary" disabled={disabled}
              onClick={() => onReject(t("manager:submissions.reasons." + key))}>{t("manager:submissions.reasons." + key)}</Button>
          ))}
          <Button type="button" variant="secondary" disabled={disabled} onClick={() => setReason("")}>
            {t("manager:submissions.reasons.other")}
          </Button>
          <Button type="button" variant="secondary" disabled={disabled} onClick={() => onReject()}>
            {t("manager:submissions.reasons.none")}
          </Button>
        </div>
      ) : <form onSubmit={(event) => {
        event.preventDefault()
        if (disabled || !valid) return
        onReject(trimmed)
      }} className="mt-3 flex flex-col gap-2">
        <label htmlFor={titleId + "-reason"} className="font-semibold text-ink">
          {t("manager:submissions.rejectReason.label")}
        </label>
        <textarea id={titleId + "-reason"} value={reason} rows={3} maxLength={500}
          className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-base text-ink"
          aria-describedby={titleId + "-private"} onChange={(event) => setReason(event.target.value)} />
        <p id={titleId + "-private"} className="text-sm text-ink-subtle">{t("manager:submissions.rejectPrivate")}</p>
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={cancel}>{t("common:cancel")}</Button>
          <Button type="submit" disabled={disabled || !valid}>{t("manager:submissions.reject")}</Button>
        </div>
      </form>}
    </DialogPanel>
  )
}
