import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { TeamCrest, TeamHead } from "@razzoozle/web/features/game/utils/teams"
import { useEffect, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Board } from "../Board"
import { FitText } from "../FitText"
import type { TeamRow } from "../finishModel"
import { TeamEmblem } from "../TeamEmblem"
import { useKeyboard } from "../useKeyboard"
import { useTeamArt } from "../useTeamArt"

const fields = {
  blue: "bg-team-blue text-team-blue-contrast",
  yellow: "bg-team-yellow text-team-yellow-contrast",
  green: "bg-team-green text-team-green-contrast",
  red: "bg-team-red text-team-red-contrast",
}

// The game whose winners have had their greeting: the board comes back from the trophies.
let greeted: string | null = null

interface FinishTeamsProps {
  rows: TeamRow[]
  format: (value: number) => string
  children: ReactNode
}

export function FinishTeams({ rows, format, children }: FinishTeamsProps) {
  const { t, i18n } = useTranslation()
  const names = rows.filter(row => row.wins).map(row => t(`game:teams.${row.team}`))
  const tie = names.length > 1
  const { height } = useKeyboard()
  const { heads, crests, moves } = useTeamArt("moment")
  const gameId = usePlayerStore(s => s.gameId)
  const [first] = useState(() => greeted !== gameId)
  useEffect(() => { greeted = gameId }, [gameId])

  const scoreSize = height < 480 ? 40 : rows.length === 4 ? (height < 700 ? 48 : 64) : 100
  function field(row: TeamRow, index: number) {
    const team = t(`game:teams.${row.team}`)
    const label = row.own ? t("game:phone.finish.ownTeam", { team }) : team
    const number = format(row.value.n)
    const value = row.value.kind === "points" ? number : t(`game:phone.finish.${row.value.kind}`, { value: number })
    const sole = row.wins && !tie
    return (
      <div key={row.team} className={`relative flex flex-auto flex-col justify-end gap-1 px-5 py-1 phone-sideways:flex-row phone-sideways:items-center ${fields[row.team]}`}>
        {index === 0 && tie && (
          <h1 className="phone-row">
            {t("game:phone.finish.tie", { teams: new Intl.ListFormat(i18n.language).format(names) })}
          </h1>
        )}
        <FitText
          as={index === 0 && !tie ? "h1" : "p"}
          text={sole ? t("game:phone.finish.wins", { team: label }) : label}
          max={rows.length === 2 ? 40 : rows.length === 3 ? 32 : 26}
          min={19}
          className="font-semibold leading-tight"
        />
        <FitText text={value} max={scoreSize} min={24} className="font-extrabold leading-none tracking-tight phone-sideways:text-right" />
        {heads && (
          <TeamEmblem
            kind={sole && crests ? "crest" : "head"}
            grows={row.wins && first && moves}
            // The narrower drawing of the crest stands above the middle of the heads.
            className={`${sole && crests ? "right-2 w-24" : "right-5 size-18"} ${index > 0 && rows.length === 4 ? "bottom-1" : "top-1"}`}
          >
            {sole && crests ? <TeamCrest team={row.team} /> : <TeamHead team={row.team} className="size-full" />}
          </TeamEmblem>
        )}
      </div>
    )
  }

  return (
    <Board
      tone="team" team={rows[0].team} edge={rows.length === 2 ? 50 : 33} testId="finale-container"
      above={<div className="-mx-5 flex flex-auto flex-col">{field(rows[0], 0)}</div>}
      below={
        <div className="phone-bleed flex flex-col">
          {rows.slice(1).map((row, i) => field(row, i + 1))}
          <div className="bg-surface px-5 py-2 text-ink">{children}</div>
        </div>
      }
    />
  )
}
