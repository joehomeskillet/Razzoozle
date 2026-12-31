import type { DisplayLobbyPlayer } from "@razzoozle/common/types/game/status"
import { resolveCharacters } from "@razzoozle/web/features/characters/useCharacters"
import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
import Room from "@razzoozle/web/features/game/components/states/Room"
import { DesignFrame } from "@razzoozle/web/features/manager/components/configurations/theme/DesignFrame"
import { useScene } from "@razzoozle/web/features/theme/scene"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { createFileRoute } from "@tanstack/react-router"

// Made-up children with the pictures a real join would give them.
const PLAYERS = [
  ["Lena", "raz:cat.b1.l0.c1"], ["Noah", "zoo:bee.b2.l1.c0"], ["Mia", "zoo:crown.b0.l0.c1"], ["Elif", "raz:bunny.b3.l2.c0"],
  ["Jonas", "raz:robot.b4.l1.c1"], ["Chiara", "zoo:flowers.b5.l2.c0"], ["Tim", "zoo:pilot.b7.l0.c0"], ["Nuria", "raz:chef.b8.l0.c0"],
]

const WaitingRoom = () => {
  const figures = useThemeStore(({ theme }) => resolveCharacters(theme, "lobby", "stage") !== "off")
  const lobbyPlayers: DisplayLobbyPlayer[] = PLAYERS.map(([username, figure]) => ({
    id: username!, username: username!, teamId: null, avatar: figures ? `dicebear:${figure}` : null,
  }))
  return (
    <div className="display-stage h-full w-full">
      {/* As a paired projector shows it (display/play.tsx). */}
      <GameWrapper statusName={undefined} controls={false} managerKioskFullBleed>
        <Room controls={false} data={{ text: "game:waitingForPlayers", inviteCode: "328504", lobbyPlayers }} />
      </GameWrapper>
    </div>
  )
}

/** The projector in the design page. Without that page around it, it stays empty. */
const StageInDesign = () => {
  useScene("lobby", "stage")
  return (
    <DesignFrame surface="stage">
      <WaitingRoom />
    </DesignFrame>
  )
}

export const Route = createFileRoute("/display/design")({
  component: StageInDesign,
})
