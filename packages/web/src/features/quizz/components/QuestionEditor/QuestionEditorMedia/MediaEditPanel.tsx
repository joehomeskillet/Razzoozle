import type { QuestionMediaType } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import { Pencil, Upload } from "lucide-react"
import type { Dispatch, SetStateAction } from "react"
import { useTranslation } from "react-i18next"

interface MediaEditPanelProps {
  /** A media request is running, possibly for another question. */
  busy?: boolean
  mediaType: QuestionMediaType
  canEditImage: boolean
  editPrompt: string
  setEditPrompt: Dispatch<SetStateAction<string>>
  editing: boolean
  handleEdit: () => void
  handleRemoveMedia: () => void
  uploading: boolean
  handleUploadClick: () => void
}

const MediaEditPanel = ({
  busy = false,
  mediaType,
  canEditImage,
  editPrompt,
  setEditPrompt,
  editing,
  handleEdit,
  handleRemoveMedia,
  uploading,
  handleUploadClick,
}: MediaEditPanelProps) => {
  const { t } = useTranslation("quizz")

  return (
    <div className="mt-2 flex w-full max-w-xl flex-col items-center gap-3">
      {/*
        img2img edit — only when the current media is an image with a /media
        URL the server can resolve. The base bytes are read server-side from
        disk (the client only sends the relative URL), so no client canvas
        editing happens here.
      */}
      {canEditImage && (
        <div className="flex w-full max-w-md flex-col items-center gap-2 rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
          <Input
            variant="sm"
            className="w-full"
            placeholder={t("quizz:question.media.editPromptPlaceholder")}
            value={editPrompt}
            onChange={(e) => setEditPrompt(e.target.value)}
            disabled={editing}
          />
          <Button
            size="sm"
            className="min-h-11"
            onClick={handleEdit}
            disabled={busy || editing || uploading || !editPrompt.trim()}
            classNameContent="gap-1.5"
          >
            {editing ? (
              <Loader className="size-5 text-white" />
            ) : (
              <Pencil className="size-5" />
            )}
            <p>
              {editing
                ? t("quizz:question.media.editing")
                : t("quizz:question.media.editButton")}
            </p>
          </Button>
        </div>
      )}

      <Button
        variant="secondary"
        size="sm"
        className="min-h-11"
        classNameContent="gap-1.5"
        data-testid="media-upload"
        onClick={handleUploadClick}
        disabled={busy || uploading || editing}
        aria-busy={uploading}
      >
        {uploading ? (
          <span aria-hidden="true">
            <Loader className="size-5" />
          </span>
        ) : (
          <Upload className="size-5" aria-hidden="true" />
        )}
        <p>
          {uploading
            ? t("quizz:question.media.uploading")
            : t(mediaType === "image" ? "quizz:question.media.replaceImage" : "quizz:question.media.uploadButton")}
        </p>
      </Button>

      <Button
        variant="secondary"
        onClick={handleRemoveMedia}
        disabled={uploading || editing}
      >
        {t(mediaType === "image" ? "quizz:question.media.removeImage" : "quizz:question.media.removeMedia")}
      </Button>
    </div>
  )
}

export default MediaEditPanel
