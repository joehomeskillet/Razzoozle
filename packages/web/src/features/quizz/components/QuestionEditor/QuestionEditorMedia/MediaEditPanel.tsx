import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import { Disclosure } from "@razzoozle/web/features/quizz/components/QuestionEditor/editorParts"
import { ImagePlus, Pencil, Trash2 } from "lucide-react"
import type { Dispatch, SetStateAction } from "react"
import { useTranslation } from "react-i18next"

interface MediaEditPanelProps {
  /** A media request is running, possibly for another question. */
  busy?: boolean
  canEditImage: boolean
  editPrompt: string
  setEditPrompt: Dispatch<SetStateAction<string>>
  editing: boolean
  handleEdit: () => void
  handleRemoveMedia: () => void
  uploading: boolean
  handleReplace: () => void
  /** Words of the host for the replace button. */
  replaceLabel?: string
}

const MediaEditPanel = ({
  busy = false,
  canEditImage,
  editPrompt,
  setEditPrompt,
  editing,
  handleEdit,
  handleRemoveMedia,
  uploading,
  handleReplace,
  replaceLabel,
}: MediaEditPanelProps) => {
  const { t } = useTranslation("quizz")

  return (
    <div className="flex min-w-48 flex-1 flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          id="media-picker-trigger"
          variant="secondary"
          size="sm"
          data-testid="media-upload"
          data-issue-path="media"
          className="aria-invalid:border-status-offline-text"
          onClick={handleReplace}
          disabled={uploading || editing}
          aria-busy={uploading}
        >
          {uploading ? (
            <span aria-hidden="true">
              <Loader className="size-5" />
            </span>
          ) : (
            <ImagePlus aria-hidden="true" />
          )}
          <p>
            {uploading
              ? t("quizz:question.media.uploading")
              : replaceLabel ?? t("quizz:media.replace")}
          </p>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={handleRemoveMedia}
          disabled={uploading || editing}
        >
          <Trash2 aria-hidden="true" />
          <p>{t("quizz:media.remove")}</p>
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
