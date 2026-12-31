import { EVENTS } from '@razzoozle/common/constants'
import { STATUS } from '@razzoozle/common/types/game/status'
import Button from '@razzoozle/web/components/Button'
import { useHostCommand } from '@razzoozle/web/features/game/hooks/useHostCommand'
import { useManagerStore } from '@razzoozle/web/features/game/stores/manager'
import { Plus, Minus } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/**
 * Host timer nudge (±10s). Only during the answer window — ending that
 * window is the toolbar main button (manager:abortQuiz). Outside
 * SELECT_ANSWER the adjust call is a no-op, so the panel stays unmounted, as it
 * does without a time limit.
 */
export default function GameControlPanel() {
  const { sendCommand } = useHostCommand()
  const { gameId, status } = useManagerStore()
  const { t } = useTranslation()

  if (status?.name !== STATUS.SELECT_ANSWER || status.data.timeLimit === false) {
    return null
  }

  return (
    <div className="flex items-center gap-2" data-testid="game-control-panel">
      <div className="flex items-center gap-1">
        <Button
          variant="stage"
          size="sm"
          className="min-w-11 rounded-sm border-2 border-ink-subtle px-2.5"
          onClick={() => sendCommand(EVENTS.MANAGER.ADJUST_TIMER, { gameId: gameId ?? undefined, deltaSeconds: -10 })}
          title={t('game:controls.subtractTime')}
          aria-label={t('game:controls.subtractTime')}
        >
          <Minus aria-hidden />
          <span className="hidden sm:inline">−10s</span>
        </Button>
        <Button
          variant="stage"
          size="sm"
          className="min-w-11 rounded-sm border-2 border-ink-subtle px-2.5"
          onClick={() => sendCommand(EVENTS.MANAGER.ADJUST_TIMER, { gameId: gameId ?? undefined, deltaSeconds: 10 })}
          title={t('game:controls.addTime')}
          aria-label={t('game:controls.addTime')}
        >
          <Plus aria-hidden />
          <span className="hidden sm:inline">+10s</span>
        </Button>
      </div>
    </div>
  )
}
