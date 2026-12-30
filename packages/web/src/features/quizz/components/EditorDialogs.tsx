import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import Select from "@razzoozle/web/components/Select"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { useId, useRef, type SyntheticEvent } from "react"
import { useTranslation } from "react-i18next"

export type EditorQuestion = "leave" | "conflict" | "deleted"
export type EditorAnswer =
  | "save" | "keepDraft" | "removeDraft" | "viewSaved" | "copy" | "overwrite" | "saveAsNew"

interface EditorDialogProps {
  /** What the editor asks. Null closes the dialog. */
  question: EditorQuestion | null
  isTemplate: boolean
  /** The browser does not hold the version on screen. */
  draftFailed: boolean
  /** Saving is not possible right now. */
  saveDisabled: boolean
  onAnswer: (answer: EditorAnswer) => void
  onClose: () => void
  /** Gets the element that had the focus before. */
  onRestoreFocus: (opener: HTMLElement | null) => void
}

/** Questions of the header with more than two answers. */
export const EditorDialog = ({
  question, isTemplate, draftFailed, saveDisabled, onAnswer, onClose, onRestoreFocus,
}: EditorDialogProps) => {
  const { t } = useTranslation()
  const opener = useRef<HTMLElement | null>(null)
  // Keep the last question while the dialog fades out.
  const last = useRef<EditorQuestion>("leave")
  if (question) last.current = question
  const shown = last.current
  const asksForDraft = shown === "leave" || shown === "conflict"

  const [title, description] = {
    leave: ["quizz:leave.title", "quizz:leave.text"],
    conflict: isTemplate
      ? ["manager:templates.conflictTitle", "quizz:leave.text"]
      : ["quizz:conflict.title", "quizz:conflict.text"],
    deleted: ["quizz:editor.deletedTitle", "quizz:editor.deletedDescription"],
  }[shown]

  // The focus stays inside during the fade-out: Enter must not run what Escape
  // has just cancelled.
  const swallowWhenClosed = question ? undefined : (event: SyntheticEvent) => {
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <RadixAlertDialog.Root open={question !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <RadixAlertDialog.Portal>
        <RadixAlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out fixed inset-0 z-50 bg-overlay" />
        <RadixAlertDialog.Content
          onClickCapture={swallowWhenClosed}
          onKeyDownCapture={swallowWhenClosed}
          onOpenAutoFocus={() => { opener.current = document.activeElement as HTMLElement | null }}
          onCloseAutoFocus={(event) => {
            // Without a Radix trigger, the focus would get lost.
            event.preventDefault()
            onRestoreFocus(opener.current)
          }}
          className="console-shell console-scroll fixed dialog-center data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out z-50 max-h-dvh w-dialog max-w-2xl overflow-y-auto wrap-anywhere rounded-theme border border-hairline bg-surface p-6 shadow-flat"
        >
          <RadixAlertDialog.Title className="text-lg font-semibold text-ink">{t(title)}</RadixAlertDialog.Title>
          <RadixAlertDialog.Description
            className="mt-2 text-ink-subtle"
            role={asksForDraft && draftFailed ? "alert" : undefined}
          >
            {t(asksForDraft && draftFailed ? "quizz:editor.draftPersistFailed" : description)}
          </RadixAlertDialog.Description>

          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            <RadixAlertDialog.Cancel asChild>
              <Button variant="secondary">{t(asksForDraft ? "quizz:leave.stay" : "common:cancel")}</Button>
            </RadixAlertDialog.Cancel>
            {shown === "leave" && (
              <>
                <Button variant="secondary" disabled={saveDisabled} onClick={() => onAnswer("save")}>
                  {t("quizz:leave.save")}
                </Button>
                <Button onClick={() => onAnswer("keepDraft")}>{t("quizz:leave.keep")}</Button>
              </>
            )}
            {shown === "conflict" && (
              <Button variant={isTemplate ? "primary" : "secondary"} disabled={saveDisabled} onClick={() => onAnswer("viewSaved")}>
                {t("quizz:conflict.view")}
              </Button>
            )}
            {shown === "conflict" && !isTemplate && (
              <Button disabled={saveDisabled} onClick={() => onAnswer("copy")}>{t("quizz:conflict.copy")}</Button>
            )}
            {shown === "deleted" && (
              <Button disabled={saveDisabled} onClick={() => onAnswer("saveAsNew")}>{t("quizz:editor.saveAsNew")}</Button>
            )}
          </div>

          {(shown === "leave" || shown === "conflict") && (
            <div className="mt-4 flex flex-col border-t border-line pt-4 sm:items-start">
              {shown === "leave" ? (
                <AlertDialog
                  trigger={<Button variant="danger">{t("quizz:leave.remove")}</Button>}
                  title={t("quizz:leave.removeTitle")}
                  description={t("quizz:leave.removeText")}
                  confirmLabel={t("quizz:leave.removeConfirm")}
                  onConfirm={() => onAnswer("removeDraft")}
                />
              ) : (
                <AlertDialog
                  trigger={<Button variant="danger" disabled={saveDisabled}>{t("quizz:conflict.overwrite")}</Button>}
                  title={t("quizz:editor.overwrite")}
                  description={t("quizz:conflict.overwriteText")}
                  confirmLabel={t("quizz:editor.overwrite")}
                  onConfirm={() => onAnswer("overwrite")}
                />
              )}
            </div>
          )}
        </RadixAlertDialog.Content>
      </RadixAlertDialog.Portal>
    </RadixAlertDialog.Root>
  )
}

interface QuizOptionsDialogProps {
  open: boolean
  onClose: () => void
  /** Missing without the right to create templates. */
  onSaveAsTemplate?: () => void
  onRestoreFocus: () => void
}

/** Settings of the whole quiz. */
export const QuizOptionsDialog = ({ open, onClose, onSaveAsTemplate, onRestoreFocus }: QuizOptionsDialogProps) => {
  const { t } = useTranslation()
  const { themeId, setThemeId } = useQuizzEditor()
  const themeTemplates = useManagerStore((state) => state.config?.themeTemplates)
  const titleId = useId()

  return (
    <DialogPanel
      open={open}
      onOpenChange={(next) => { if (!next) onClose() }}
      titleId={titleId}
      title={t("quizz:canvas.options")}
      size="s"
      contentId="quiz-options"
      onCloseAutoFocus={(event) => {
        event.preventDefault()
        onRestoreFocus()
      }}
    >
      <div className="flex flex-col items-start gap-4">
        <label className="flex w-full flex-col gap-2 text-sm font-medium text-ink-muted">
          {t("quizz:themePicker.label")}
          <Select value={themeId} onChange={(event) => setThemeId(event.target.value)} className="w-full truncate sm:w-full">
            <option value="">{t("quizz:themePicker.global")}</option>
            {(themeTemplates ?? []).map((theme) => (
              <option key={theme.id} value={theme.id}>{theme.name}</option>
            ))}
            {themeId && !themeTemplates?.some((theme) => theme.id === themeId) && (
              <option value={themeId}>{themeId}</option>
            )}
          </Select>
        </label>
        {onSaveAsTemplate && (
          <Button variant="secondary" data-testid="editor-save-template-btn" onClick={onSaveAsTemplate}>
            {t("manager:templates.saveAsTemplate")}
          </Button>
        )}
      </div>
    </DialogPanel>
  )
}
