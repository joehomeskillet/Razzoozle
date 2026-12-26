import type { QuestionMediaType } from "@razzoozle/common/types/game"
import { questionMediaValidator } from "@razzoozle/common/validators/quizz"
import type { QuestionMedia as Media } from "@razzoozle/common/types/game"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import MediaPickerModal from "@razzoozle/web/features/quizz/components/MediaPickerModal"
import MediaEditPanel from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/MediaEditPanel"
import MediaEmptyCard from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/MediaEmptyCard"
import { useMediaGeneration } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/useMediaGeneration"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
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
    // mediaUrl is "" without input, so a missing URL hits the translated
    // "invalidMediaUrl" message instead of zod's built-in type error.
    const result = questionMediaValidator.safeParse({
      type,
      url: mediaUrl.trim(),
    })

    if (!result.success) {
      setUrlError({
        questionId: currentQuestion.id,
        url: mediaUrl,
        message: result.error.issues[0].message,
      })
      urlInputRef.current?.focus()

      return
    }

    updateQuestion(currentIndex, { media: result.data, mediaUrlDraft: undefined })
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

  return (
    <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-3 p-4">
      {loadFailed ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-2 text-center text-sm font-semibold text-status-offline-text"
        >
          <ImageOff className="size-10" aria-hidden />
          <p>{t("quizz:question.media.loadError")}</p>
        </div>
      ) : (
        // Only around the medium: the library dialog's errors bubble through React.
        <div
          className="contents"
          onErrorCapture={() => setFailedMedia(questionMedia)}
        >
          <QuestionMedia
            media={questionMedia}
            alt={t("quizz:question.media.alt")}
          />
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
