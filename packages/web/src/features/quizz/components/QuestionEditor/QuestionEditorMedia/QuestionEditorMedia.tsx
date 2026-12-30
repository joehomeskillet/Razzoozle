import type { QuestionMedia as Media } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Loader from "@razzoozle/web/components/Loader"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { MediaDialog } from "@razzoozle/web/features/quizz/components/MediaDialog"
import MediaEditPanel from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/MediaEditPanel"
import { useMediaGeneration } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/useMediaGeneration"
import { EditorFeedbackContext } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { adoptPendingEntry, isYoutubePage } from "@razzoozle/web/features/quizz/pendingEntry"
import clsx from "clsx"
import { ImageOff, ImagePlus } from "lucide-react"
import { useContext, useId, useState } from "react"
import { useTranslation } from "react-i18next"

interface QuestionEditorMediaViewProps {
  generation: ReturnType<typeof useMediaGeneration>
}

/** The media line. Its parent holds the requests, so they outlive the line. */
export const QuestionEditorMediaView = ({
  generation,
}: QuestionEditorMediaViewProps) => {
  const { currentQuestion, isManager } = useQuizzEditor()
  const { issue } = useContext(EditorFeedbackContext)
  const questionMedia = currentQuestion.media
  const { t } = useTranslation()
  const hintId = useId()
  const imageOnly = currentQuestion.type === "drop-pin"
  // The medium that did not load. Any change makes a new object and retries.
  const [failedMedia, setFailedMedia] = useState<Media>()
  const loadFailed = !!questionMedia && failedMedia === questionMedia

  // The dialog belongs to one question and its medium. A picture that arrives closes it.
  const [openFor, setOpenFor] = useState<{ questionId: string; media?: Media } | null>(null)
  if (openFor && (openFor.questionId !== currentQuestion.id || openFor.media !== questionMedia)) {
    setOpenFor(null)
  }
  const setOpen = (open: boolean) =>
    setOpenFor(open ? { questionId: currentQuestion.id, media: questionMedia } : null)

  const { setMedia, uploading, generating, enhancing } = generation
  const working = uploading || generating || enhancing

  // A restored draft can hold a link without a type. Say here what a save would say.
  const pending = !openFor && currentQuestion.mediaUrlDraft !== undefined
    ? adoptPendingEntry(currentQuestion).issue
    : undefined
  const problem =
    (issue?.path[0] === "media" ? issue.message : undefined) ??
    (pending?.path[0] === "media" ? t(pending.message) : undefined)
  // In the editor the line sits inside the card of the zones and is its first step.
  const inPictureCard = imageOnly && isManager
  // Video and sound offer nothing to draw on. They stay stored until a picture replaces them.
  const firstStep = inPictureCard &&
    (!questionMedia || questionMedia.type === "video" || questionMedia.type === "audio")
  // The card of the zones says what to do; here only a failed save adds to it.
  const hint = problem ?? (inPictureCard
    ? undefined
    : imageOnly
      ? t("errors:quizz.dropPinMediaRequired")
      : isManager ? t("quizz:media.hint") : undefined)

  // The zones are drawn on the picture itself, so it is not shown a second time.
  const shownBelow = imageOnly && questionMedia?.type === "image"

  return (
    <div className={clsx("relative z-10 flex flex-wrap items-center gap-4", !inPictureCard && "p-4")}>
      {questionMedia?.type && !shownBelow && !firstStep && (
        <div
          // A player has no width of its own.
          className={clsx("min-w-0 max-w-full xl:max-w-3/5", questionMedia.type === "audio" && "w-full sm:w-80")}
          // Let go again over the canvas, the preview would count as a new file.
          onDragStart={(event) => event.preventDefault()}
        >
          {loadFailed ? (
            <div
              role="alert"
              className="flex items-center gap-2 text-sm font-medium text-status-offline-text"
            >
              <ImageOff className="size-10 shrink-0" aria-hidden />
              <p>
                {t(isYoutubePage(questionMedia.url)
                  ? "quizz:question.media.youtubeUnsupported"
                  : "quizz:question.media.loadError")}
              </p>
            </div>
          ) : (
            // Only around the medium: the library dialog's errors bubble through React.
            <div className="contents" onErrorCapture={() => setFailedMedia(questionMedia)}>
              <QuestionMedia
                media={questionMedia}
                alt={t("quizz:question.media.alt")}
                maxHeight="12rem"
              />
            </div>
          )}
        </div>
      )}

      {(firstStep || !questionMedia?.type) && (
        <div className={clsx("flex w-full gap-x-4 gap-y-2", firstStep ? "flex-col" : "flex-wrap items-center")}>
          <Button
            id="media-picker-trigger"
            variant="secondary"
            size="sm"
            data-testid="media-upload"
            data-issue-path="media"
            data-field-message={hint ? hintId : undefined}
            className={clsx(
              "aria-invalid:border-status-offline-text",
              firstStep && "min-h-24 sm:min-h-40 w-full border-2 border-dashed border-ink-subtle bg-surface-2",
            )}
            onClick={() => setOpen(true)}
            // A file dropped here goes on to the canvas behind, which uploads it. The
            // focus comes along, so it can move on to the drawing when the picture is there.
            onDrop={firstStep ? (event) => event.currentTarget.focus() : undefined}
            disabled={uploading}
            aria-busy={working || undefined}
          >
            {working ? (
              <span aria-hidden="true">
                <Loader className="size-5" />
              </span>
            ) : (
              <ImagePlus aria-hidden />
            )}
            <p>
              {t(uploading
                ? "quizz:question.media.uploading"
                : imageOnly ? "quizz:dropPin.choose" : "quizz:media.add")}
            </p>
          </Button>
          {hint && (
            <p
              id={hintId}
              role={issue?.path[0] === "media" ? "alert" : undefined}
              className={clsx(
                "min-w-0 text-sm",
                !firstStep && "flex-1 basis-40",
                problem ? "font-medium text-status-offline-text" : "text-ink-subtle",
              )}
            >
              {hint}
            </p>
          )}
          {((!firstStep && questionMedia) || currentQuestion.mediaUrlDraft?.trim()) && (
            <Button variant="secondary" size="sm" onClick={() => setMedia()} disabled={uploading}>
              {t("quizz:media.remove")}
            </Button>
          )}
        </div>
      )}

      {questionMedia?.type && !firstStep && (
        <MediaEditPanel
          key={currentQuestion.id}
          busy={generation.busy}
          canEditImage={generation.canEditImage}
          editPrompt={generation.editPrompt}
          setEditPrompt={generation.setEditPrompt}
          editing={generation.editing}
          handleEdit={generation.handleEdit}
          handleRemoveMedia={() => setMedia()}
          uploading={uploading}
          handleReplace={() => setOpen(true)}
          replaceLabel={inPictureCard ? t("quizz:dropPin.change") : undefined}
        />
      )}

      <MediaDialog
        open={openFor !== null}
        onOpenChange={setOpen}
        imageOnly={imageOnly}
        onPick={setMedia}
        onFile={generation.uploadFile}
        generation={generation}
      />
    </div>
  )
}

const QuestionEditorMedia = () => {
  const generation = useMediaGeneration()
  return <><QuestionEditorMediaView generation={generation} />{generation.replacementDialog}</>
}

export default QuestionEditorMedia
