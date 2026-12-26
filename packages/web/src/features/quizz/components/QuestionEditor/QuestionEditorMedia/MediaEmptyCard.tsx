import type { QuestionMediaType } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import { EditorFeedbackContext } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import { isYoutubePage } from "@razzoozle/web/features/quizz/pendingEntry"
import clsx from "clsx"
import {
  ChevronDown,
  Image,
  Library,
  Music,
  Sparkles,
  Upload,
  Video,
  Wand2,
} from "lucide-react"
import {
  useContext,
  useId,
  useState,
  type ChangeEvent,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react"
import { useTranslation } from "react-i18next"

interface MediaEmptyCardProps {
  /** URL typed so far; not attached to the question before a type is chosen. */
  mediaUrl: string
  /** Translation key; set while the typed URL is rejected. */
  urlError?: string
  /** The question cannot be saved without an image. */
  imageRequired: boolean
  urlInputRef: RefObject<HTMLInputElement | null>
  isManager: boolean
  /** A media request is running, possibly for another question. */
  busy: boolean
  uploading: boolean
  generating: boolean
  enhancing: boolean
  aiPrompt: string
  setAiPrompt: (value: string) => void
  enhancedPrompt: string | null
  setPickerOpen: Dispatch<SetStateAction<boolean>>
  handleChangeMedia: (e: ChangeEvent<HTMLInputElement>) => void
  hadnleChangeMediaType: (type: QuestionMediaType) => () => void
  handleUploadClick: () => void
  handleRemoveLegacyMedia?: () => void
  handleEnhance: () => void
  handleGenerate: () => void
}

const MediaEmptyCard = ({
  mediaUrl,
  urlError,
  imageRequired,
  urlInputRef,
  isManager,
  busy,
  uploading,
  generating,
  enhancing,
  aiPrompt,
  setAiPrompt,
  enhancedPrompt,
  setPickerOpen,
  handleChangeMedia,
  hadnleChangeMediaType,
  handleUploadClick,
  handleRemoveLegacyMedia,
  handleEnhance,
  handleGenerate,
}: MediaEmptyCardProps) => {
  const { t } = useTranslation("quizz")
  const { issue } = useContext(EditorFeedbackContext)
  const baseId = useId()
  const hintId = `${baseId}-hint`
  const panelId = `${baseId}-more`
  const urlId = `${baseId}-url`
  const urlMessageId = `${baseId}-url-message`
  const promptId = `${baseId}-prompt`
  // A failed save about the medium: the typed link if there is one, else the missing image.
  const mediaIssue = issue?.path[0] === "media" ? issue : null
  const isMissing = !!mediaIssue && !mediaUrl.trim()
  const [open, setOpen] = useState(Boolean(
    urlError || mediaUrl || aiPrompt || enhancedPrompt || generating || enhancing,
  ))
  const [seenIssue, setSeenIssue] = useState(mediaIssue)
  if (mediaIssue !== seenIssue) {
    setSeenIssue(mediaIssue)
    if (mediaIssue && mediaUrl.trim()) setOpen(true)
  }
  const urlProblem = urlError ? t(urlError) : mediaIssue?.message
  const urlMessage = urlProblem ??
    (isYoutubePage(mediaUrl)
      ? t("quizz:question.media.youtubeUnsupported")
      : !imageRequired && mediaUrl.trim() ? t("quizz:question.media.chooseTypeHint") : null)
  const mediaTypes = ([
    ["image", Image],
    ["video", Video],
    ["audio", Music],
  ] as const).filter(([type]) => !imageRequired || type === "image")

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p
          id={hintId}
          role={isMissing ? "alert" : undefined}
          className={clsx("min-w-0 flex-1 basis-40 text-sm", isMissing ? "font-medium text-status-offline-text" : "text-ink-subtle")}
        >
          {imageRequired ? t("errors:quizz.dropPinMediaRequired") : t("quizz:question.addMediaHint")}
        </p>
        <div className="flex flex-wrap gap-2">
          {/* Public upload — available to everyone on /submit. */}
          <Button
            variant="secondary"
            size="sm"
            data-testid="media-upload"
            data-field-message={imageRequired ? hintId : undefined}
            className="aria-invalid:border-status-offline-text"
            onClick={handleUploadClick}
            disabled={busy}
          >
            {uploading ? <Loader className="size-5" /> : <Upload aria-hidden />}
            <p>
              {uploading
                ? t("quizz:question.media.uploading")
                : t("quizz:question.media.uploadButton")}
            </p>
          </Button>
          {/*
            The media-library picker is manager-only: it relies on the
            withAuth-gated MEDIA.LIST event, which never resolves on the
            public /submit page (isManager=false), so hide it entirely there.
          */}
          {isManager && (
            <Button
              id="media-picker-trigger"
              variant="secondary"
              size="sm"
              onClick={() => setPickerOpen(true)}
            >
              <Library aria-hidden />
              <p>{t("manager:mediaPicker.openButton")}</p>
            </Button>
          )}
          {handleRemoveLegacyMedia && (
            <Button variant="secondary" size="sm" onClick={handleRemoveLegacyMedia} disabled={busy}>
              {t("quizz:question.media.removeMedia")}
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            onClick={() => setOpen(!open)}
          >
            <p>{t("quizz:question.media.more")}</p>
            <ChevronDown className={clsx(open && "rotate-180")} aria-hidden />
          </Button>
        </div>
      </div>

      {open && (
        <div id={panelId} className="flex flex-col gap-4 border-t border-line pt-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={urlId} className="block text-sm font-medium text-ink-muted">
              {t("quizz:question.media.linkInsert")}
            </label>
            <div className="flex flex-wrap gap-2">
              <Input
                id={urlId}
                ref={urlInputRef}
                data-testid="media-url-input"
                className="min-w-0 flex-1 basis-60 aria-invalid:border-status-offline-text"
                placeholder={t("quizz:question.mediaUrlPlaceholder")}
                aria-invalid={urlError ? true : undefined}
                aria-describedby={urlMessage ? urlMessageId : undefined}
                value={mediaUrl}
                onChange={handleChangeMedia}
              />
              {mediaTypes.map(([type, Icon]) => (
                <Button
                  key={type}
                  variant="secondary"
                  size="sm"
                  onClick={hadnleChangeMediaType(type)}
                >
                  <Icon aria-hidden />
                  <p>{t(`quizz:question.media.${type}`)}</p>
                </Button>
              ))}
            </div>
            {urlMessage && (
              <p
                id={urlMessageId}
                role={urlProblem ? "alert" : "status"}
                className={clsx("text-sm", urlProblem ? "font-medium text-status-offline-text" : "text-ink-subtle")}
              >
                {urlMessage}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor={promptId} className="block text-sm font-medium text-ink-muted">
                {t("quizz:question.media.generateImage")}
              </label>
              <Input
                id={promptId}
                className="w-full"
                placeholder={t("quizz:question.media.aiPromptPlaceholder")}
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                disabled={generating}
              />
            </div>

            {/* Show the suggested rewrite alongside the author's input. */}
            {enhancedPrompt !== null && (
              <div className="w-full rounded-lg border border-hairline bg-surface-2 p-3">
                <p className="text-sm font-medium text-ink-muted">
                  {t("quizz:question.media.rawLabel")}
                </p>
                <p className="mb-2 text-sm text-ink-muted">{aiPrompt}</p>
                <p className="text-sm font-medium text-ink-muted">
                  {t("quizz:question.media.enhancedLabel")}
                </p>
                <p className="text-sm text-ink">{enhancedPrompt}</p>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleEnhance}
                disabled={busy || !aiPrompt.trim()}
              >
                {enhancing ? <Loader className="size-5" /> : <Wand2 aria-hidden />}
                <p>
                  {enhancing
                    ? t("quizz:question.media.enhancing")
                    : t("quizz:question.media.enhanceButton")}
                </p>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleGenerate}
                disabled={busy || !aiPrompt.trim()}
              >
                {generating ? <Loader className="size-5" /> : <Sparkles aria-hidden />}
                <p>{t("quizz:question.media.generate")}</p>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default MediaEmptyCard
