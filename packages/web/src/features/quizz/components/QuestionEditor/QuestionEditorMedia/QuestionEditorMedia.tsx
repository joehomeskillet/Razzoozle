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
import { useImperativeHandle, useRef, useState, type ChangeEvent, type Ref } from "react"
import { useTranslation } from "react-i18next"

interface MediaDraftProps {
  pendingChangesRef?: Ref<boolean>
}

interface QuestionEditorMediaViewProps extends MediaDraftProps {
  generation: ReturnType<typeof useMediaGeneration>
}

/** The media card. Its parent holds the requests, so they outlive the card. */
export const QuestionEditorMediaView = ({
  generation,
  pendingChangesRef,
}: QuestionEditorMediaViewProps) => {
  const { updateQuestion, currentIndex, currentQuestion, isManager } =
    useQuizzEditor()
  const questionMedia = currentQuestion.media
  const { t } = useTranslation()
  const [pickerOpen, setPickerOpen] = useState(false)
  // A typed URL is only a draft until its media type is chosen, so a half-done
  // or cleared input never ends up in the question. Bound to the question id.
  const [urlDraft, setUrlDraft] = useState({
    questionId: "",
    url: "",
    error: "",
  })
  const draft = urlDraft.questionId === currentQuestion.id ? urlDraft : undefined
  const mediaUrl = draft ? draft.url : (questionMedia?.url ?? "")
  const urlInputRef = useRef<HTMLInputElement>(null)
  // The medium that did not load. Any change makes a new object and retries.
  const [failedMedia, setFailedMedia] = useState<Media>()
  const loadFailed = !!questionMedia && failedMedia === questionMedia
  const resetDraft = () => setUrlDraft({ questionId: "", url: "", error: "" })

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

  useImperativeHandle(pendingChangesRef, () => busy || (questionMedia?.type
    ? canEditImage && !!editPrompt.trim()
    : !!(draft?.url.trim() || aiPrompt.trim())
  ))

  const handleSelectFromLibrary = (url: string) => {
    updateQuestion(currentIndex, { media: { type: "image", url } })
  }

  const hadnleChangeMediaType = (type: QuestionMediaType) => () => {
    // mediaUrl is "" without input, so a missing URL hits the translated
    // "invalidMediaUrl" message instead of zod's built-in type error.
    const result = questionMediaValidator.safeParse({
      type,
      url: mediaUrl.trim(),
    })

    if (!result.success) {
      setUrlDraft({
        questionId: currentQuestion.id,
        url: mediaUrl,
        error: result.error.issues[0].message,
      })
      urlInputRef.current?.focus()

      return
    }

    updateQuestion(currentIndex, { media: result.data })
    resetDraft()
  }

  const handleRemoveMedia = () => {
    if (!questionMedia) {
      return
    }

    updateQuestion(currentIndex, { media: undefined })
    resetDraft()
  }

  const handleChangeMedia = (e: ChangeEvent<HTMLInputElement>) => {
    setUrlDraft({
      questionId: currentQuestion.id,
      url: e.target.value,
      error: "",
    })

    // Older questions may still hold a URL without a type; editing it turns it
    // into a draft as well.
    if (questionMedia) {
      updateQuestion(currentIndex, { media: undefined })
    }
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
          mediaUrl={mediaUrl}
          urlError={draft?.error}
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
          handleEnhance={handleEnhance}
          handleGenerate={handleGenerate}
        />
      )}

      {questionMedia?.type && (
        <MediaEditPanel
          busy={busy}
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

const QuestionEditorMedia = ({ pendingChangesRef }: MediaDraftProps) => (
  <QuestionEditorMediaView generation={useMediaGeneration()} pendingChangesRef={pendingChangesRef} />
)

export default QuestionEditorMedia
