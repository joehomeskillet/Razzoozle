import * as RadixDialog from "@radix-ui/react-dialog"
import type { GameResult } from "@razzoozle/common/types/game"
import ResultModalAnswers from "@razzoozle/web/features/manager/components/ResultModal/ResultModalAnswers"
import ResultModalHeader from "@razzoozle/web/features/manager/components/ResultModal/ResultModalHeader"
import ResultModalStats from "@razzoozle/web/features/manager/components/ResultModal/ResultModalStats"
import ResultModalTable from "@razzoozle/web/features/manager/components/ResultModal/ResultModalTable"
import {
  ResultModalProvider,
  useResultModal,
} from "@razzoozle/web/features/manager/contexts/result-modal-context"
import { useLayoutEffect, useRef } from "react"

// The dialog title (`result.subject`) is rendered inside ResultModalHeader; this
// shared id wires Radix's `aria-labelledby` to that heading.
export const RESULT_MODAL_TITLE_ID = "result-modal-title"

interface Props {
  result: GameResult
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
}

// One scroll owner for everything below the header, in both directions: a long
// answer list never squeezes the player table out of the dialog, and the sticky
// table head keeps working on phones, where the table can be wider than it.
const ResultModalBody = () => {
  const { questionIndex } = useResultModal()
  const scrollerRef = useRef<HTMLDivElement>(null)

  // The prev/next buttons sit outside the scroller, so a new question would
  // otherwise open wherever the previous one was left.
  useLayoutEffect(() => {
    if (scrollerRef.current) {
      scrollerRef.current.scrollTop = 0
    }
  }, [questionIndex])

  return (
    <div
      ref={scrollerRef}
      className="console-scroll min-h-0 flex-1 overflow-auto overscroll-contain"
    >
      {/* Stays put while a wide table is scrolled sideways. */}
      <div className="sticky left-0">
        <ResultModalAnswers />
        <ResultModalStats />
      </div>
      <ResultModalTable />
    </div>
  )
}

// Radix gives us focus-trap, aria-modal, Escape-to-close, return-focus and
// body-scroll-lock for free. We use `react-dialog` (not `react-alert-dialog`)
// because this is a browsable results viewer with prev/next navigation, not an
// urgent confirmation — so it should carry `role="dialog"`, not
// `role="alertdialog"`. Parts used: Root/Portal/Overlay/Content; the Title and
// Close live in ResultModalHeader.
const ResultModal = ({ result, onClose, onCloseAutoFocus }: Props) => (
  <RadixDialog.Root
    open
    onOpenChange={(next) => {
      if (!next) {
        onClose()
      }
    }}
  >
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out fixed inset-0 z-60 bg-black/40" />
      <RadixDialog.Content
        aria-labelledby={RESULT_MODAL_TITLE_ID}
        aria-describedby={undefined}
        onCloseAutoFocus={onCloseAutoFocus}
        // Portaled out of .console-shell: re-pin the console tokens here.
        className="console-shell fixed dialog-center data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out z-60 flex max-h-[92vh] w-dialog max-w-2xl flex-col overflow-hidden rounded-theme bg-surface shadow-flat focus:outline-none"
      >
        <ResultModalProvider result={result} onClose={onClose}>
          <ResultModalHeader />
          <ResultModalBody />
        </ResultModalProvider>
      </RadixDialog.Content>
    </RadixDialog.Portal>
  </RadixDialog.Root>
)

export default ResultModal
