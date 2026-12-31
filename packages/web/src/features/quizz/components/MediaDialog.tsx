import { EVENTS } from "@razzoozle/common/constants"
import type { QuestionMedia, QuestionMediaType } from "@razzoozle/common/types/game"
import type { MediaMeta } from "@razzoozle/common/types/media"
import { QUIZ_COVERS, QUIZ_MOTIFS } from "@razzoozle/common/validators/quizz"
import { quizCoverUrl } from "@razzoozle/web/features/characters/art/cover"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import {
  MANAGER_MEDIA_ACCEPT,
  mediaDisplayName,
  mediaSearchFilter,
} from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/acceptedMedia"
import { useMediaDragDrop } from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/useMediaDragDrop"
import { MEDIA_LOAD_FAILED } from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/useMediaUpload"
import { ACK_TIMEOUT_MS } from "@razzoozle/web/features/manager/components/configurations/useAckQueue"
import EmptyState from "@razzoozle/web/features/manager/components/console/EmptyState"
import MediaAiPanel from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/MediaAiPanel"
import type { useMediaGeneration } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/useMediaGeneration"
import { EditorFeedbackContext } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { isYoutubePage, mediaUrlProblem } from "@razzoozle/web/features/quizz/pendingEntry"
import clsx from "clsx"
import { Check, Image, ImageOff, Images, Music, SearchX, Upload, Video } from "lucide-react"
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type JSX,
} from "react"
import { useTranslation } from "react-i18next"

const PICTURE_ACCEPT = MANAGER_MEDIA_ACCEPT.split(",").filter((type) => type.startsWith("image/")).join(",")

const LINK_TYPES = [
  ["image", Image],
  ["video", Video],
  ["audio", Music],
] as const

interface MediaTileProps {
  item: MediaMeta
  selected: boolean
  onSelect: () => void
  /** Whether the selected tile shows its picture right now. */
  onReady: (ready: boolean) => void
}

/** One library image. It can only be chosen while its file is loaded. */
const MediaTile = ({ item, selected: wanted, onSelect, onReady }: MediaTileProps) => {
  const { t } = useTranslation()
  const name = mediaDisplayName(item.filename)
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading")
  const failed = status === "failed"
  const loading = status === "loading"
  const selected = wanted && !failed
  const ready = wanted && status === "loaded"

  // A tile that comes back after another source or search loads its file anew.
  useEffect(() => {
    if (!ready) return
    onReady(true)
    return () => onReady(false)
  }, [ready, onReady])

  return (
    // aria-disabled while loading: a disabled tile could not be tabbed to, and
    // a lazy image further down only loads once it is scrolled into view.
    <button
      type="button"
      onClick={status === "loaded" ? onSelect : undefined}
      disabled={failed}
      aria-disabled={loading || undefined}
      aria-pressed={selected}
      title={name}
      className={clsx(
        // The search stays above the pictures and must not cover the focused one.
        "relative flex min-h-11 scroll-mt-56 flex-col overflow-hidden rounded-lg text-left outline-2 -outline-offset-2 transition-colors duration-150 enabled:not-aria-disabled:hover:outline-brand-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary disabled:cursor-not-allowed aria-disabled:cursor-wait",
        selected ? "bg-accent-tint outline-brand-primary" : "bg-surface outline-hairline",
      )}
    >
      <div className="relative flex aspect-video w-full items-center justify-center bg-surface-2">
        {loading && <Loader className="absolute size-6 text-ink-subtle" />}
        {failed ? (
          <span role="status" className="flex flex-col items-center gap-1 p-2 text-center text-xs text-status-offline-text">
            <ImageOff aria-hidden className="size-6" />
            {t("quizz:question.media.loadError")}
          </span>
        ) : (
          // The file name below is the label.
          <img
            src={item.url}
            alt=""
            loading="lazy"
            className={clsx("absolute inset-0 size-full object-contain", loading && "invisible")}
            onLoad={() => setStatus("loaded")}
            onError={() => setStatus("failed")}
          />
        )}
      </div>
      <p
        className="w-full truncate px-3 py-2 text-xs font-semibold text-ink-muted"
        title={name}
      >
        {name}
      </p>
      {selected && (
        // Lies on the picture, which would cover an outline, and takes no room. The state is on aria-pressed.
        <span aria-hidden className="pointer-events-none absolute inset-0 rounded-lg border-3 border-brand-primary">
          {/* The check of SelectableRow. Its light ring sets it off from a dark picture. */}
          <span className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-sm border-2 border-surface bg-accent-contrast text-surface">
            <Check className="size-4" />
          </span>
        </span>
      )}
    </button>
  )
}

type Source = "device" | "library" | "link" | "ai" | "motifs"

type MediaDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
} & ({
  quizCover: true
  imageOnly?: never
  onPick?: never
  onFile?: never
  generation?: never
} | {
  quizCover?: false
  /** For a place in a picture. */
  imageOnly?: boolean
  onPick: (media: QuestionMedia) => void
  onFile: (file: File) => void
  /** The requests of the open question. Without them no AI picture is offered. */
  generation?: ReturnType<typeof useMediaGeneration>
})

/** Every way to a medium for the open question. The public page has no library and no AI. */
export function MediaDialog({
  open,
  onOpenChange,
  quizCover,
  imageOnly = false,
  onPick,
  onFile,
  generation,
}: MediaDialogProps): JSX.Element {
  const { currentQuestion, isManager, quizzId, cover, setCover } = useQuizzEditor()
  const { socket } = useSocket()
  const { t } = useTranslation("quizz")
  const { issue } = useContext(EditorFeedbackContext)
  const { media, mediaUrlDraft } = currentQuestion
  const busy = !!generation?.busy
  const aiAvailable = !!generation?.aiAvailable
  const aiInUse = aiAvailable && !!(
    generation?.aiPrompt || generation?.enhancedPrompt || generation?.generating || generation?.enhancing
  )

  const [source, setSource] = useState<Source>("device")
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState<string>()
  const [selectedReady, setSelectedReady] = useState(false)
  // Typed here only: the question changes with the choice of a type.
  const [link, setLink] = useState("")
  const [linkError, setLinkError] = useState<{ link: string; message: string }>()
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      // A restored draft or an old question may hold a link whose type was never chosen.
      const stored = mediaUrlDraft ?? (media && !media.type ? media.url : "")
      setLink(stored)
      setSource(quizCover ? "motifs" : stored ? "link" : aiInUse ? "ai" : "device")
      setSearch("")
      setSelected(quizCover ? cover ?? undefined : undefined)
      setLinkError(undefined)
    }
  }

  const fileRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const linkRef = useRef<HTMLInputElement>(null)
  const linkId = useId()
  const linkMessageId = useId()

  const pick = (next: QuestionMedia) => {
    if (quizCover) setCover(next.url)
    else onPick(next)
    onOpenChange(false)
  }

  // ---- device ---------------------------------------------------------------
  const giveFile = (file?: File) => {
    if (!file || busy || !onFile) return
    onFile(file)
    onOpenChange(false)
  }

  const { dragActive, handleDragEnter, handleDragLeave, handleDragOver, handleDrop } =
    useMediaDragDrop(([file]) => giveFile(file))
  // React hands events of the dialog on to the canvas behind it, which takes files too.
  const here = (handle: (event: DragEvent<HTMLDivElement>) => void) => (event: DragEvent<HTMLDivElement>) => {
    event.stopPropagation()
    handle(event)
  }

  // ---- library --------------------------------------------------------------
  // null until the first reply: "empty" must not be claimed before that.
  const [items, setItems] = useState<MediaMeta[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  // A request replaced by a newer one no longer counts, however it ends.
  const latestRequest = useRef(0)

  const requestMedia = useCallback(() => {
    const request = ++latestRequest.current
    setLoadFailed(false)
    socket
      .timeout(ACK_TIMEOUT_MS)
      .emit(EVENTS.MEDIA.LIST, { scope: "all" }, (error, reply) => {
        if (request !== latestRequest.current) return
        if (!error && Array.isArray(reply)) {
          setItems(reply)
        } else {
          setLoadFailed(true)
        }
      })
  }, [socket])

  const libraryShown = open && source === "library"
  useEffect(() => {
    if (libraryShown) requestMedia()
  }, [libraryShown, requestMedia])

  useEvent(
    EVENTS.MEDIA.DATA,
    useCallback((next: MediaMeta[]) => {
      setItems(next)
      setLoadFailed(false)
    }, []),
  )

  useEvent(
    EVENTS.MEDIA.ERROR,
    useCallback((message: string) => {
      if (message === MEDIA_LOAD_FAILED) setLoadFailed(true)
    }, []),
  )

  const images = useMemo(() => (items ?? []).filter((item) => item.type === "image"), [items])
  const found = useMemo(() => images.filter(mediaSearchFilter(search)), [images, search])
  const chosen = found.find((item) => item.url === selected)

  // ---- link -----------------------------------------------------------------
  const attachLink = (type: QuestionMediaType) => {
    const message = mediaUrlProblem(link.trim())

    if (message) {
      setLinkError({ link, message })
      linkRef.current?.focus()

      return
    }

    pick({ type, url: link.trim() })
  }

  const typeProblem = linkError?.link === link ? linkError.message : undefined
  const saveProblem = link.trim() && issue?.path[0] === "media" ? issue.message : undefined
  const linkProblem = typeProblem ? t(typeProblem) : saveProblem
  const linkHint = isYoutubePage(link)
    ? t("quizz:question.media.youtubeUnsupported")
    : link.trim() && isManager && !imageOnly ? t("quizz:question.media.chooseTypeHint") : undefined
  const linkMessage = linkProblem ?? linkHint
  const linkTypes = LINK_TYPES.filter(([type]) =>
    type === "image" || (!imageOnly && (type === "video" || isManager)),
  )

  const sources: [Source, string][] = quizCover ? [
    ["motifs", t("quizz:cover.motifs")],
    ["library", t("quizz:cover.custom")],
  ] : [
    ["device", t("quizz:media.device")],
    ...(isManager ? [["library", t("quizz:media.library")] as [Source, string]] : []),
    ["link", t("quizz:media.link")],
    ...(aiAvailable ? [["ai", t("quizz:question.media.generateImage")] as [Source, string]] : []),
  ]

  return (
    <DialogPanel
      open={open}
      onOpenChange={onOpenChange}
      contentId={quizCover ? "quiz-cover" : "media-picker"}
      titleId={quizCover ? "quiz-cover-title" : "media-picker-title"}
      title={t(quizCover ? "quizz:cover.title" : imageOnly ? "quizz:dropPin.choose" : "quizz:media.add")}
      size={quizCover ? "m" : "xl"}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t("common:cancel")}
          </Button>
          {source === "library" && (
            <Button
              type="button"
              disabled={!chosen || !selectedReady}
              onClick={() => chosen && selectedReady && pick({ type: "image", url: chosen.url })}
            >
              {t("quizz:media.useSelected")}
            </Button>
          )}
        </>
      }
    >
      <div
        className="relative flex min-h-96 flex-col gap-3"
        onDragEnter={here(handleDragEnter)}
        onDragLeave={here(handleDragLeave)}
        onDragOver={here(handleDragOver)}
        onDrop={here(handleDrop)}
      >
        {dragActive && !busy && !quizCover && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-theme border-2 border-dashed border-brand-primary bg-accent-tint font-semibold text-accent-contrast"
          >
            {t("quizz:media.dropHere")}
          </div>
        )}
        {/* Only the pictures scroll. The offsets cover the padding of the panel. */}
        <div className="sticky -top-2 z-10 -mx-6 -mt-2 flex flex-col gap-3 bg-surface px-6 pt-2 pb-1">
          <div className="flex flex-wrap gap-2">
            {sources.map(([key, label]) => (
              <FilterPill key={key} active={source === key} onClick={() => setSource(key)}>
                {label}
              </FilterPill>
            ))}
          </div>
          {source === "library" && (
            <div className="flex flex-wrap gap-2">
              <Input
                ref={searchRef}
                id="media-picker-search"
                aria-label={t("manager:mediaPicker.search")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("manager:mediaPicker.searchPlaceholder")}
                className="min-w-0 flex-1 basis-60"
              />
              {search.trim() && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setSearch("")
                    searchRef.current?.focus()
                  }}
                >
                  {t("quizz:picker.clearSearch")}
                </Button>
              )}
            </div>
          )}
        </div>

        {source === "motifs" && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[null, ...QUIZ_COVERS].map((value) => {
              const key = value?.slice(3)
              const active = (cover ?? null) === value
              const label = !key ? t("quizz:cover.auto")
                : QUIZ_MOTIFS.some((motif) => motif === value)
                  ? t(`quizz:cover.${key}`)
                  : t(`manager:selectQuizz.experienceMode.options.${key}.name`)
              return (
                <button
                  key={value ?? "auto"}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setCover(value)
                    onOpenChange(false)
                  }}
                  className={clsx(
                    "flex min-h-11 min-w-0 scroll-mt-28 items-center gap-2 rounded-theme border-2 p-1 text-left text-sm font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                    active ? "border-ink bg-accent-tint" : "border-ink-subtle bg-surface",
                    value ? "flex-col" : "col-span-full",
                  )}
                >
                  <img alt="" className={clsx("aspect-video rounded-theme object-cover", value ? "w-full" : "w-16")} src={quizCoverUrl(quizzId ?? "", value ?? undefined)} />
                  <span className="flex w-full min-w-0 items-center justify-between gap-1 px-1 pb-1">
                    {label}
                    {active && <Check aria-hidden className="size-4 shrink-0" strokeWidth={4} />}
                  </span>
                </button>
              )
            })}
          </div>
        )}
        {source === "device" && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="flex flex-1 flex-col items-center justify-center gap-3 rounded-theme border-2 border-dashed border-ink-subtle bg-surface-2 p-6 text-center font-semibold text-ink-muted transition-colors enabled:hover:border-brand-primary enabled:hover:bg-accent-tint disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Upload className="size-8" aria-hidden />
              {t(imageOnly || !isManager ? "quizz:media.dropImage" : "quizz:media.drop")}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept={imageOnly || !isManager ? PICTURE_ACCEPT : MANAGER_MEDIA_ACCEPT}
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                // Allow choosing the same file again.
                event.target.value = ""
                giveFile(file)
              }}
            />
          </>
        )}

        {source === "library" && loadFailed && (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-xl bg-status-offline-bg p-4 text-sm text-status-offline-text">
            <p>{t(MEDIA_LOAD_FAILED)}</p>
            <Button type="button" variant="secondary" onClick={requestMedia}>
              {t("common:offlinePage.retry")}
            </Button>
          </div>
        )}
        {source !== "library" || (loadFailed && images.length === 0) ? null : items === null ? (
          <Loader className="mx-auto my-8 size-10 text-ink-subtle" />
        ) : images.length === 0 ? (
          <EmptyState
            icon={Images}
            headline={t("manager:media.emptyHeadline")}
            hint={t("manager:mediaPicker.empty")}
          />
        ) : found.length === 0 ? (
          <EmptyState icon={SearchX} headline={t("manager:mediaPicker.noResults")} />
        ) : (
          <div className="grid auto-rows-min grid-cols-2 gap-3 p-0.5 sm:grid-cols-4 lg:grid-cols-6">
            {found.map((item) => (
              <MediaTile
                key={item.id}
                item={item}
                selected={item.url === selected}
                onSelect={() => setSelected(item.url)}
                onReady={setSelectedReady}
              />
            ))}
          </div>
        )}

        {source === "link" && (
          <div className="flex flex-col gap-1">
            <label htmlFor={linkId} className="block text-sm font-medium text-ink-muted">
              {t("quizz:question.media.linkInsert")}
            </label>
            <div className="flex flex-wrap gap-2">
              <Input
                id={linkId}
                ref={linkRef}
                data-testid="media-url-input"
                className="min-w-0 flex-1 basis-60 aria-invalid:border-status-offline-text"
                placeholder={t("quizz:question.mediaUrlPlaceholder")}
                aria-invalid={linkProblem ? true : undefined}
                aria-describedby={linkMessage ? linkMessageId : undefined}
                value={link}
                onChange={(event) => setLink(event.target.value)}
              />
              {linkTypes.map(([type, Icon]) => (
                <Button key={type} type="button" variant="secondary" size="sm" onClick={() => attachLink(type)}>
                  <Icon aria-hidden />
                  <p>{t(`quizz:question.media.${type}`)}</p>
                </Button>
              ))}
            </div>
            {linkMessage && (
              <p
                id={linkMessageId}
                role={linkProblem ? "alert" : "status"}
                className={clsx("text-sm", linkProblem ? "font-medium text-status-offline-text" : "text-ink-subtle")}
              >
                {linkMessage}
              </p>
            )}
          </div>
        )}

        {source === "ai" && generation && <MediaAiPanel generation={generation} />}
      </div>
    </DialogPanel>
  )
}
