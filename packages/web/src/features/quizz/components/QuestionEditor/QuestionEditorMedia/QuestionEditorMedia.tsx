import type { QuestionMediaType } from "@razzoozle/common/types/game"
import { questionMediaValidator } from "@razzoozle/common/validators/quizz"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import MediaPickerModal from "@razzoozle/web/features/quizz/components/MediaPickerModal"
import MediaEditPanel from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/MediaEditPanel"
import MediaEmptyCard from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/MediaEmptyCard"
import { useMediaGeneration } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/useMediaGeneration"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { useState, type ChangeEvent } from "react"
import toast from "react-hot-toast"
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
  // A typed URL is only a draft until its media type is chosen, so a half-done
  // or cleared input never ends up in the question. Bound to the question id.
  const [urlDraft, setUrlDraft] = useState({ questionId: "", url: "" })
  const mediaUrl =
    urlDraft.questionId === currentQuestion.id
      ? urlDraft.url
      : (questionMedia?.url ?? "")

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
      toast.error(t(result.error.issues[0].message))

      return
    }

    updateQuestion(currentIndex, { media: result.data })
    setUrlDraft({ questionId: "", url: "" })
  }

  const handleRemoveMedia = () => {
    if (!questionMedia) {
      return
    }

    updateQuestion(currentIndex, { media: undefined })
    setUrlDraft({ questionId: "", url: "" })
  }

  const handleChangeMedia = (e: ChangeEvent<HTMLInputElement>) => {
    setUrlDraft({ questionId: currentQuestion.id, url: e.target.value })

    // Older questions may still hold a URL without a type; editing it turns it
    // into a draft as well.
    if (questionMedia) {
      updateQuestion(currentIndex, { media: undefined })
    }
  }

  return (
    <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-3 p-4">
      <QuestionMedia media={currentQuestion.media} alt={t("quizz:question.media.alt")} />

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

const QuestionEditorMedia = () => (
  <QuestionEditorMediaView generation={useMediaGeneration()} />
)

export default QuestionEditorMedia
