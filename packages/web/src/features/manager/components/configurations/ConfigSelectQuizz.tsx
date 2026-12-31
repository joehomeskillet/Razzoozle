import Button from "@razzoozle/web/components/Button"
import LabelFilterPills from "@razzoozle/web/components/labels/LabelFilterPills"
import FilterGroup from "@razzoozle/web/components/manager/FilterGroup"
import { InlineNotice } from "@razzoozle/web/components/manager/InlineNotice"
import {
  EmptyState, SearchField, SelectionBar, WorkspaceDetail, WorkspaceSplit, WorkspaceTabs, useEntitySelection,
} from "../console/workspace"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useDeleteFocus } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import { useRouter } from "@tanstack/react-router"
import clsx from "clsx"
import { BookOpen, ClipboardList, Link, Play, SlidersHorizontal, SquareCheck, Trash2, X } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import ConfigManageQuizz from "./ConfigManageQuizz"
import { useLabelManager } from "./labels/useLabelManager"
import { rememberQuizList, takeQuizListReturn } from "./play/quizListReturn"
import QuizzDrafts from "./quizzes/QuizzDrafts"
import QuizzList from "./quizzes/QuizzList"
import { useQuizzManager } from "./quizzes/useQuizzManager"
import AssignmentCreateDialog from "./assignments/AssignmentCreateDialog"
import { OptionsDialog } from "./play/OptionsDialog"
import { ALL_OPTIONS_BUTTON_ID, StartSheet } from "./play/StartSheet"
import { useQuizStart } from "./play/useQuizStart"
import { QuizSortSelect } from "./quizzes/quizSort"

const SEARCH_ID = "play-quizz-search"

const ConfigSelectQuizz = () => {
  const config = useConfig()
  const router = useRouter()
  const { t, i18n } = useTranslation()
  const manager = useQuizzManager()
  const { quizz, search, setSearch, sortKey, setSortKey, showArchived, setShowArchived } = manager
  const { labels, loaded } = useLabelManager(!!config.klassenEnabled)
  const [activeFilterId, setFilter] = useState<number | null>(null)
  const [bulk, setBulk] = useState(false)
  const [assignmentId, setAssignment] = useState<string | null>(null)
  const [anchor, setAnchor] = useState<string | null>(null)
  const sheetActions = useRef<HTMLDivElement>(null)
  const pageFeedback = useRef<HTMLDivElement>(null)
  const section = showArchived ? "archive" : "active"
  const existing = quizz.filter(q => !q.archived)
  const filtered = (q: typeof quizz[number]) =>
    !config.klassenEnabled || activeFilterId === null || q.labelIds?.includes(activeFilterId)
  const active = manager.activeQuizz.filter(filtered)
  const archive = manager.archivedQuizz.filter(filtered)
  const visible = showArchived ? archive : active
  const selection = useEntitySelection(active.map(q => q.id), existing.map(q => q.id))
  const marked = existing.filter(q => selection.isSelected(q.id))
  const bulkFocus = useDeleteFocus("quizz-select-all", "quiz-heading")
  const rowFocus = useDeleteFocus(SEARCH_ID, "quiz-heading")
  const clearFilters = () => {
    setSearch("")
    setFilter(null)
  }
  const {
    selected, selectedQuiz, selectQuiz,
    options, changeOptions, classes, optionsOpen, openOptions, closeOptions, returnFocusTo,
    startDisabled, startQuiz, startError, running, heldBack, resumeGame,
    ended, showResult,
  } = useQuizStart(showArchived ? [] : active, () => {
    clearFilters()
    setAnchor(null)
    setShowArchived(false)
    setBulk(false)
    selection.clear()
  })
  const assignmentQuiz = config.klassenEnabled && existing.find(q => q.id === assignmentId)

  useLayoutEffect(() => {
    if (!(startError || heldBack) || optionsOpen || assignmentId) return
    const actions = sheetActions.current
    const sheet = actions?.closest(".dialog-sheet")
    if (!sheet || !(sheet.contains(document.activeElement) || document.activeElement === document.body)) return
    actions?.querySelector<HTMLButtonElement>(heldBack ? "button" : '[data-testid="quizz-start-btn"]')?.focus()
  }, [startError, heldBack, optionsOpen, assignmentId])

  // Without the sheet a phone shows the reason above the list, which may be scrolled away.
  useEffect(() => {
    if ((startError || heldBack) && !sheetActions.current?.closest(".dialog-sheet")) {
      pageFeedback.current?.scrollIntoView({ block: "nearest" })
    }
  }, [startError, heldBack])

  useEffect(() => {
    if (!assignmentQuiz) setAssignment(null)
    if (!config.klassenEnabled || (loaded && !labels.some(l => l.id === activeFilterId))) setFilter(null)
  }, [assignmentQuiz, config.klassenEnabled, activeFilterId, loaded, labels])

  // The router also sees editors reached via a draft, a template or AI.
  useEffect(() => router.subscribe("onBeforeNavigate", ({ toLocation }) => {
    if (!/^\/manager\/(quizz|template)(\/|$)/.test(toLocation.pathname)) return
    const edited = visible.find(q => toLocation.pathname === `/manager/quizz/${encodeURIComponent(q.id)}`)
    const scrollAnchor = edited?.id ?? selected
    rememberQuizList({ search, sortKey, section, activeFilterId, selectedId: selected, scrollAnchor })
  }))

  useLayoutEffect(() => {
    const back = takeQuizListReturn()
    if (!back) return
    setSearch(back.search)
    setSortKey(back.sortKey)
    setShowArchived(back.section === "archive")
    setFilter(back.activeFilterId)
    if (back.selectedId) selectQuiz(back.selectedId)
    setAnchor(back.scrollAnchor)
  }, [])

  const focusRow = (id?: string) => {
    const target = id && document.querySelector<HTMLElement>(`[data-testid="quizz-row-${CSS.escape(id)}"]`)
    if (target) {
      target.focus({ preventScroll: true })
      target.scrollIntoView({ block: "nearest" })
    } else rowFocus.focusList()
  }
  const returning = quizz.find(q => q.id === anchor)
  const hidden = returning && !visible.some(q => q.id === anchor)
  useLayoutEffect(() => {
    if (!anchor || hidden) return
    focusRow(returning?.id)
    if (returning) setAnchor(null)
  }, [anchor, returning, hidden])

  const removed = useRef<{ id: string; index: number; archived: boolean } | null>(null)
  useLayoutEffect(() => {
    const target = removed.current
    if (!target || quizz.some(q => q.id === target.id && !!q.archived === target.archived)) return
    removed.current = null
    if (document.activeElement?.id !== SEARCH_ID) focusRow(visible[Math.min(target.index, visible.length - 1)]?.id)
  })
  const trackRemoval = (id: string) => {
    const index = visible.findIndex(q => q.id === id)
    const target = { id, index, archived: !!visible[index]?.archived }
    removed.current = target
    return () => {
      if (removed.current === target) removed.current = null
    }
  }

  const handleCopyLink = async (mode: "solo" | "study") => {
    if (!selected) {
      return
    }

    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/quizz/${encodeURIComponent(selected)}/${mode}`,
      )
      if (mode === "solo") {
        toast.success(t("common:copied"))
        return
      }
      // Two sentences to read, so they get their own lines and more time.
      toast.success(
        <span>
          <span className="block">{t("common:copied")}</span>
          <span className="block font-normal">{t("manager:selectQuizz.studyLinkHint")}</span>
        </span>,
        { duration: 8000 },
      )
    } catch {
      toast.error(t("manager:result.share.copyFailed"))
    }
  }

  const stopBulk = () => {
    selection.clear()
    setBulk(false)
  }
  const createQuiz = () => void manager.navigate({ to: "/manager/quizz" })
  const onlyArchived = !bulk && !showArchived && !existing.length && quizz.length > 0
  const startFeedback = !!(startError || running) && <>
    {startError && <InlineNotice tone="error">{startError}</InlineNotice>}
    {running && (
      <InlineNotice tone={heldBack ? "error" : "info"}
        action={{ label: t("manager:play.resume"), onClick: resumeGame }}>
        {t("manager:play.running", { name: running.subject })}
      </InlineNotice>
    )}
  </>
  const startButton = (
    <Button type="button" variant="ghost" data-testid="quizz-start-btn"
      className="workspace-yellow w-full rounded-sm text-sm text-ink" onClick={startQuiz}
      disabled={startDisabled} aria-disabled={startDisabled} aria-label={t("manager:quizz.openLobby")} title={!selected ? t("manager:quizz.pleaseSelect") : startDisabled ? t("manager:reasons.busy") : undefined}>
      <Play aria-hidden />
      {t("manager:quizz.openLobby")}
    </Button>
  )
  const linkClass = "text-sm underline decoration-2 underline-offset-4"
  const detail = showArchived ? (
    <WorkspaceDetail title={t("manager:quizz.archivedSection")} meta={t("manager:quizz.archivedHint")}
      secondary={[{ label: t("manager:quizList.back"), onClick: () => setShowArchived(false) }]} />
  ) : bulk ? (
    <WorkspaceDetail title={t("manager:bulk.selected", { count: marked.length })}
      meta={t("manager:quizList.bulkHint")} secondary={[{ label: t("quizz:list.selectDone"), onClick: stopBulk }]}>
      <ul className="list-disc pl-4">{marked.map(q => <li key={q.id}>{q.subject}</li>)}</ul>
    </WorkspaceDetail>
  ) : (
    <StartSheet quiz={selectedQuiz} options={options} config={config} onChange={changeOptions}
      optionsOpen={optionsOpen} onOpenAll={() => openOptions(ALL_OPTIONS_BUTTON_ID)}>
      <div ref={sheetActions} className="flex flex-col gap-3 border-t-2 border-line pt-4">
        {startFeedback && <div data-testid="play-sheet-feedback" className="workspace-notice-detail flex-col gap-3 *:border-2">{startFeedback}</div>}
        {startButton}
      </div>
      {selected && (
        <div className="flex flex-wrap justify-center">
          <Button type="button" variant="ghost" size="sm" className={linkClass} data-testid="play-copy-btn"
            aria-label={t("manager:selectQuizz.copySoloLink")} onClick={() => void handleCopyLink("solo")}>
            <Link aria-hidden />{t("manager:quizList.practice")}
          </Button>
          <Button type="button" variant="ghost" size="sm" className={linkClass} data-testid="play-copy-study-btn"
            aria-label={t("manager:selectQuizz.copyStudyLink")} onClick={() => void handleCopyLink("study")}>
            <BookOpen aria-hidden />{t("manager:quizList.study")}
          </Button>
          {config.klassenEnabled && (
            <Button type="button" variant="ghost" size="sm" className={linkClass} data-testid="play-assignment-btn"
              id="play-assignment-panel-trigger" aria-haspopup="dialog" onClick={() => setAssignment(selected)}>
              <ClipboardList aria-hidden />{t("manager:assignments.createTitle")}
            </Button>
          )}
        </div>
      )}
    </StartSheet>
  )

  return (
    <div data-testid="play-page">
      <ConfigManageQuizz manager={manager} bulk={bulk} marked={marked} hiddenCount={selection.hiddenCount}
        deselect={selection.deselect} onBulkCloseAutoFocus={bulkFocus.onCloseAutoFocus}
        rowFocus={rowFocus} onDelete={trackRemoval} createQuiz={createQuiz}>
        {startFeedback && (
          // Archive and bulk mode have no start button in the details to stand beside.
          <div ref={pageFeedback} className={clsx("flex flex-col gap-3", !showArchived && !bulk && "workspace-notice-page")}>
            {startFeedback}
          </div>
        )}
        {ended !== undefined && (
          <InlineNotice
            tone={ended ? "ok" : "info"}
            action={ended ? {
              label: t("manager:after.result"),
              onClick: showResult,
            } : undefined}
          >
            {ended ? t("manager:after.ended") : t("manager:after.endedNoResult")}
          </InlineNotice>
        )}
        {hidden && (
          <InlineNotice tone="info" action={{ label: t("manager:quizList.show"), onClick: () => {
            clearFilters()
            setShowArchived(!!returning.archived)
          } }}>
            {returning.subject}
          </InlineNotice>
        )}
        <WorkspaceSplit detail={detail} detailKey={showArchived ? "archived" : bulk ? "bulk" : selectedQuiz?.id} sheetTitle={t("manager:quizList.prepare")}
          mobileFooter={bulk || showArchived ? undefined : (open, sheetOpen) => ({
            context: <span className="line-clamp-1 text-sm font-semibold wrap-anywhere">
              {selectedQuiz?.subject ?? t("manager:quizList.choose")}
              {selectedQuiz?.questionCount != null && " · " + t("manager:selectQuizz.meta.questions", { count: selectedQuiz.questionCount })}
            </span>,
            secondaryActions: <Button type="button" variant="secondary" size="sm" aria-haspopup="dialog"
              id="play-sheet-trigger" data-testid="play-sheet-btn" onClick={e => open(e.currentTarget)}>
              <SlidersHorizontal aria-hidden />{t("manager:quizList.options")}
            </Button>,
            primaryAction: sheetOpen ? null : startButton,
          })}>
          {() => <section tabIndex={-1} aria-label={t("manager:quizList.title")}>
            {quizz.length > 0 && (
              <div className="mb-3 flex items-start gap-2">
                <SearchField id={SEARCH_ID} value={search} onChange={value => { setAnchor(null); setSearch(value) }}
                  placeholder={t("manager:quizz.searchPlaceholder")} label={t("manager:quizz.search")}
                  className="relative min-w-0 flex-1" />
                <QuizSortSelect value={sortKey} onChange={setSortKey} />
              </div>
            )}
            {config.klassenEnabled && labels.length > 0 && (
              <FilterGroup label={t("manager:tabs.labels")}>
                <div className="**:rounded-sm!">
                  <LabelFilterPills labels={labels} activeId={activeFilterId} onChange={id => { setAnchor(null); setFilter(id) }} />
                </div>
              </FilterGroup>
            )}
            {search.trim() && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span role="status">{t("manager:quizList.hits", { total: visible.length.toLocaleString(i18n.language) })}</span>
                {!bulk && !showArchived && archive.length > 0 && (
                  <Button type="button" variant="ghost" size="sm" className={linkClass} onClick={() => { setAnchor(null); setShowArchived(true) }}>
                    {t("manager:quizList.archiveHits", { count: archive.length })}
                  </Button>
                )}
              </div>
            )}
            <WorkspaceTabs label={t("manager:quizList.title")} value={section}
              tabs={[
                { key: "active", label: t("manager:quizList.active"), count: existing.length },
                { key: "archive", label: t("manager:quizz.archivedSection"), count: quizz.length - existing.length, disabled: bulk },
              ]}
              onChange={key => { setAnchor(null); setShowArchived(key === "archive") }}
              actions={!showArchived && (bulk || !!existing.length) && (
                <Button type="button" variant="ghost" size="sm" className={linkClass} data-testid="quiz-select"
                  onClick={() => bulk ? stopBulk() : setBulk(true)}>
                  {bulk ? <X aria-hidden /> : <SquareCheck aria-hidden />}
                  {bulk ? t("common:cancel") : t("manager:quizList.select")}
                </Button>
              )}>
              {!showArchived && !bulk && <QuizzDrafts />}
              {bulk && <SelectionBar id="quizz-select-all" emptyFocusId="quiz-heading" label={t("manager:quizList.title")}
                selectedCount={marked.length} hiddenCount={selection.hiddenCount} totalCount={active.length}
                allSelected={selection.allSelected} someSelected={selection.someSelected}
                onToggleAll={selection.toggleAll} onClear={selection.clear}
                actions={[{
                  key: "delete", icon: Trash2, label: t("manager:bulk.deleteSelected"), destructive: true,
                  disabled: manager.busy, onClick: event => {
                    bulkFocus.capture(event)
                    manager.setBulkDeleteOpen(true)
                  },
                }]} />}
              {visible.length ? (
                <QuizzList quizzes={visible} selected={selected} bulk={bulk ? selection.selected : undefined}
                  onSelect={bulk ? selection.toggle : selectQuiz}
                  onEdit={quizzId => void manager.navigate({ to: "/manager/quizz/$quizzId", params: { quizzId } })}
                  busy={manager.busy} handleExport={manager.handleExport}
                  handleArchived={(id, archived) => manager.handleArchived(id, archived, trackRemoval(id))}
                  setPendingDelete={manager.setPendingDelete} setPendingDuplicate={manager.setPendingDuplicate} capture={rowFocus.capture}
                  labels={config.klassenEnabled ? labels : []} />
              ) : showArchived && !search && !activeFilterId ? (
                <EmptyState headline={t("manager:quizList.archiveEmpty")}
                  action={{ label: t("manager:quizList.back"), onClick: () => setShowArchived(false) }} />
              ) : !quizz.length ? (
                <EmptyState headline={t("manager:play.empty")} action={{ label: t("manager:quizz.create"), onClick: createQuiz }} />
              ) : onlyArchived ? (
                <EmptyState headline={t("manager:play.onlyArchived")}
                  action={{ label: t("manager:play.openArchive"), onClick: () => setShowArchived(true) }} />
              ) : (
                <EmptyState headline={search.trim() ? t("manager:play.nothing", { query: search.trim() }) : t("manager:quizz.noResults")}
                  action={{ label: t("manager:quizList.reset"), onClick: () => { setAnchor(null); clearFilters(); rowFocus.focusList() } }} />
              )}
            </WorkspaceTabs>
          </section>}
        </WorkspaceSplit>
      </ConfigManageQuizz>

      <OptionsDialog
        open={optionsOpen}
        options={options}
        config={config}
        classes={classes}
        onApply={changeOptions}
        onClose={closeOptions}
        returnFocusTo={returnFocusTo}
      />

      {assignmentQuiz && (
        <AssignmentCreateDialog
          quiz={assignmentQuiz}
          classes={classes}
          onClose={() => {
            setAssignment(null)
            requestAnimationFrame(() => {
              const trigger = document.getElementById("play-assignment-panel-trigger") ?? document.getElementById("play-sheet-trigger")
              trigger?.focus()
            })
          }}
        />
      )}

    </div>
  )
}

export default ConfigSelectQuizz
