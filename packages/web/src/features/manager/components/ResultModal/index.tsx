import * as RadixDialog from "@radix-ui/react-dialog"
import type { GameResult } from "@razzoozle/common/types/game"
import ResultModalAnswers from "@razzoozle/web/features/manager/components/ResultModal/ResultModalAnswers"
import ResultModalHeader from "@razzoozle/web/features/manager/components/ResultModal/ResultModalHeader"
import ResultModalStats from "@razzoozle/web/features/manager/components/ResultModal/ResultModalStats"
import ResultModalTable from "@razzoozle/web/features/manager/components/ResultModal/ResultModalTable"
import PersonSheet from "@razzoozle/web/features/manager/components/results/PersonSheet"
import ResultMatrix from "@razzoozle/web/features/manager/components/results/ResultMatrix"
import {
  ResultModalProvider,
  useResultModal,
} from "@razzoozle/web/features/manager/contexts/result-modal-context"
import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from "react"

// The dialog title (`result.subject`) is rendered inside ResultModalHeader; this
// shared id wires Radix's `aria-labelledby` to that heading.
export const RESULT_MODAL_TITLE_ID = "result-modal-title"

export type ResultView = "fragen" | "personen"

export interface ResultViewProps {
  view: ResultView
  onViewChange: (view: ResultView) => void
  onShare: (event: MouseEvent<HTMLElement>) => void
}

// `person` is the row key of the sheet that replaces the tables.
interface PersonViewProps extends ResultViewProps {
  person?: string
  onPersonChange?: (key?: string) => void
}

interface Props extends PersonViewProps {
  result: GameResult
  names?: { visible: boolean; toggle: () => void }
  shareConfirmation?: ReactNode
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
}

// Below 64rem one scroller owns everything under the header, in both directions:
// a long answer list never squeezes the player table out of the dialog, and the
// sticky table head keeps working on phones, where the table can be wider than
// it. From 64rem on the question stays on the left and both columns scroll.
const ResultModalQuestion = ({ onOpenPerson }: { onOpenPerson?: (key: string) => void }) => {
  const { questionIndex } = useResultModal()
  const scrollerRef = useRef<HTMLDivElement>(null)

  // The prev/next buttons sit outside the scroller, so a new question would
  // otherwise open wherever the previous one was left.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    for (const box of [scroller, ...Array.from(scroller.children ?? [])]) box.scrollTop = 0
  }, [questionIndex])

  return (
    <div
      ref={scrollerRef}
      className="console-scroll min-h-0 flex-auto overflow-auto overscroll-contain lg:flex lg:overflow-hidden"
    >
      {/* Stays put while a wide table is scrolled sideways. */}
      <div className="console-scroll sticky left-0 lg:static lg:w-104 lg:shrink-0 lg:overflow-y-auto lg:overscroll-contain lg:border-r lg:border-line">
        <ResultModalAnswers />
        <ResultModalStats />
      </div>
      <div className="console-scroll lg:min-w-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain">
        <ResultModalTable onOpenPerson={onOpenPerson} />
      </div>
    </div>
  )
}

export const ResultModalContent = ({ view, onViewChange, onShare, person, onPersonChange }: PersonViewProps) => {
  const { result, total, goToQuestion } = useResultModal()

  if (person !== undefined && onPersonChange) {
    return (
      <PersonSheet
        result={result}
        rowKey={person}
        onSelect={onPersonChange}
        onBack={() => onPersonChange()}
      />
    )
  }

  return (
    <>
      <ResultModalHeader view={view} onViewChange={onViewChange} onShare={onShare} />
      {view === "personen" || total === 0 ? (
        <ResultMatrix
          onOpenQuestion={(index) => {
            goToQuestion(index)
            onViewChange("fragen")
          }}
          onOpenPerson={onPersonChange}
        />
      ) : (
        <ResultModalQuestion onOpenPerson={onPersonChange} />
      )}
    </>
  )
}

// Radix gives us focus-trap, aria-modal, Escape-to-close, return-focus and
// body-scroll-lock for free. We use `react-dialog` (not `react-alert-dialog`)
// because this is a browsable results viewer with prev/next navigation, not an
// urgent confirmation — so it should carry `role="dialog"`, not
// `role="alertdialog"`. Parts used: Root/Portal/Overlay/Content; the Title and
// Close live in ResultModalHeader.
const ResultModal = ({ result, names, shareConfirmation, onClose, onCloseAutoFocus, ...view }: Props) => (
  <RadixDialog.Root
    open
    onOpenChange={(next) => {
      if (!next) {
        onClose()
      }
    }}
  >
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out fixed inset-0 z-50 bg-overlay" />
      <RadixDialog.Content
        aria-labelledby={RESULT_MODAL_TITLE_ID}
        aria-describedby={undefined}
        onCloseAutoFocus={onCloseAutoFocus}
        data-person-dialog={view.person === undefined ? undefined : ""}
        // Portaled out of .console-shell: re-pin the console tokens here.
        className="workspace console-shell fixed dialog-center data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out z-50 w-dialog dialog-sized dialog-xl overflow-hidden rounded-sm border-2 border-ink bg-surface focus:outline-none"
      >
        <ResultModalProvider result={result} onClose={onClose} names={names}>
          <ResultModalContent {...view} />
        </ResultModalProvider>
        {shareConfirmation}
      </RadixDialog.Content>
    </RadixDialog.Portal>
  </RadixDialog.Root>
)

export default ResultModal
