import type { QuestionMediaType } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import { Disclosure } from "@razzoozle/web/features/quizz/components/QuestionEditor/editorParts"
import { Pencil, Trash2, Upload } from "lucide-react"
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
    <div className="flex min-w-48 flex-1 flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          data-testid="media-upload"
          className="aria-invalid:border-status-offline-text"
          onClick={handleUploadClick}
          disabled={busy || uploading || editing}
          aria-busy={uploading}
        >
          {uploading ? (
            <span aria-hidden="true">
              <Loader className="size-5" />
            </span>
          ) : (
            <Upload aria-hidden="true" />
          )}
          <p>
            {uploading
              ? t("quizz:question.media.uploading")
              : t(mediaType === "image" ? "quizz:question.media.replaceImage" : "quizz:question.media.uploadButton")}
          </p>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={handleRemoveMedia}
          disabled={uploading || editing}
        >
          <Trash2 aria-hidden="true" />
          <p>{t(mediaType === "image" ? "quizz:question.media.removeImage" : "quizz:question.media.removeMedia")}</p>
        </Button>
      </div>
      {/*
        img2img edit — only when the current media is an image with a /media
        URL the server can resolve. The base bytes are read server-side from
        disk (the client only sends the relative URL), so no client canvas
        editing happens here.
      */}
      {canEditImage && (
        <Disclosure label={t("quizz:question.media.editButton")} open={editing || editPrompt !== ""}>
          <Input
            className="w-full"
            aria-label={t("quizz:question.media.editPromptPlaceholder")}
            placeholder={t("quizz:question.media.editPromptPlaceholder")}
            value={editPrompt}
            onChange={(e) => setEditPrompt(e.target.value)}
            disabled={editing}
          />
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            onClick={handleEdit}
            disabled={busy || editing || uploading || !editPrompt.trim()}
          >
            {editing ? <Loader className="size-5" /> : <Pencil aria-hidden="true" />}
            <p>
              {editing
                ? t("quizz:question.media.editing")
                : t("quizz:question.media.applyEdit")}
            </p>
          </Button>
        </Disclosure>
      )}
    </div>
  )
}

export default MediaEditPanel
