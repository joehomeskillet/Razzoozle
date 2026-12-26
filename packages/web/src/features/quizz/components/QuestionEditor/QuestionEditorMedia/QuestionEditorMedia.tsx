import type { QuestionMediaType } from "@razzoozle/common/types/game"
import type { QuestionMedia as Media } from "@razzoozle/common/types/game"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import MediaPickerModal from "@razzoozle/web/features/quizz/components/MediaPickerModal"
import MediaEditPanel from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/MediaEditPanel"
import MediaEmptyCard from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/MediaEmptyCard"
import { useMediaGeneration } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/useMediaGeneration"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { isYoutubePage, mediaUrlProblem } from "@razzoozle/web/features/quizz/pendingEntry"
import clsx from "clsx"
import { ImageOff } from "lucide-react"
import { useRef, useState, type ChangeEvent } from "react"
import { useTranslation } from "react-i18next"

interface QuestionEditorMediaViewProps {
  generation: ReturnType<typeof useMediaGeneration>
}

/** The media card. Its parent holds the requests, so they outlive the card. */
export const QuestionEditorMediaView = ({
  generation,
}: QuestionEditorMediaViewProps) => {
  const { updateQuestion, currentIndex, currentQuestion, isManager } =
    useQuizzEditor()
  const questionMedia = currentQuestion.media
  const { t } = useTranslation()
  const [pickerOpen, setPickerOpen] = useState(false)
  const mediaUrl = currentQuestion.mediaUrlDraft ?? questionMedia?.url ?? ""
  const [urlError, setUrlError] = useState<{ questionId: string; url: string; message: string }>()
  const urlInputRef = useRef<HTMLInputElement>(null)
  // The medium that did not load. Any change makes a new object and retries.
  const [failedMedia, setFailedMedia] = useState<Media>()
  const loadFailed = !!questionMedia && failedMedia === questionMedia

  const {
    fileInputRef,
    aiPrompt,
    setAiPrompt,
    busy,
    generating,
    uploading,
    enhancedPrompt,
    enhancing,
    editPrompt,
    setEditPrompt,
    editing,
    canEditImage,
    handleGenerate,
    handleUploadClick,
    handleFile,
    handleEnhance,
    handleEdit,
  } = generation

  const handleSelectFromLibrary = (url: string) => {
    updateQuestion(currentIndex, { media: { type: "image", url }, mediaUrlDraft: undefined })
    setUrlError(undefined)
  }

  const hadnleChangeMediaType = (type: QuestionMediaType) => () => {
    const url = mediaUrl.trim()
    const message = mediaUrlProblem(url)

    if (message) {
      setUrlError({ questionId: currentQuestion.id, url: mediaUrl, message })
      urlInputRef.current?.focus()

      return
    }

    updateQuestion(currentIndex, { media: { type, url }, mediaUrlDraft: undefined })
    setUrlError(undefined)
  }

  const handleRemoveMedia = () => {
    if (!questionMedia) {
      return
    }

    updateQuestion(currentIndex, { media: undefined, mediaUrlDraft: undefined })
    setUrlError(undefined)
  }

  const handleChangeMedia = (e: ChangeEvent<HTMLInputElement>) => {
    const url = e.target.value
    updateQuestion(currentIndex, { mediaUrlDraft: url === (questionMedia?.url ?? "") ? undefined : url })
    setUrlError(undefined)
  }

  // The zones are drawn on the picture itself, so it is not shown a second time.
  const shownBelow = currentQuestion.type === "drop-pin" && questionMedia?.type === "image"

  return (
    <div className="relative z-10 flex flex-wrap items-center gap-4 p-4">
      {questionMedia?.type && !shownBelow && (
        <div
          // A player has no width of its own.
          className={clsx("min-w-0 max-w-full sm:max-w-3/5", questionMedia.type === "audio" && "w-full sm:w-80")}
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

      {/* Hidden, public file input shared by the upload button below. */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFile}
      />

      {!questionMedia?.type && (
        <MediaEmptyCard
          key={`${currentQuestion.id}:${currentQuestion.type}`}
          mediaUrl={mediaUrl}
          urlError={urlError?.questionId === currentQuestion.id && urlError.url === mediaUrl ? urlError.message : undefined}
          imageRequired={currentQuestion.type === "drop-pin"}
          urlInputRef={urlInputRef}
          isManager={isManager}
          busy={busy}
          uploading={uploading}
          generating={generating}
          enhancing={enhancing}
          aiPrompt={aiPrompt}
          setAiPrompt={setAiPrompt}
          enhancedPrompt={enhancedPrompt}
          setPickerOpen={setPickerOpen}
          handleChangeMedia={handleChangeMedia}
          hadnleChangeMediaType={hadnleChangeMediaType}
          handleUploadClick={handleUploadClick}
          handleRemoveLegacyMedia={questionMedia ? handleRemoveMedia : undefined}
          handleEnhance={handleEnhance}
          handleGenerate={handleGenerate}
        />
      )}

      {questionMedia?.type && (
        <MediaEditPanel
          key={currentQuestion.id}
          busy={busy}
          mediaType={questionMedia.type}
          canEditImage={canEditImage}
          editPrompt={editPrompt}
          setEditPrompt={setEditPrompt}
          editing={editing}
          handleEdit={handleEdit}
          handleRemoveMedia={handleRemoveMedia}
          uploading={uploading}
          handleUploadClick={handleUploadClick}
        />
      )}

      {isManager && (
        <MediaPickerModal
          open={pickerOpen}
          onClose={() => setPickerOpen(false)}
          onSelect={handleSelectFromLibrary}
        />
      )}
    </div>
  )
}

const QuestionEditorMedia = () => (
  <QuestionEditorMediaView generation={useMediaGeneration()} />
)

export default QuestionEditorMedia
