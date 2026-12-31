import type { Team } from "@razzoozle/common/constants"
import { STATUS, type CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { createInstance } from "i18next"
import { useLayoutEffect, useState, type JSX, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { FlowerPowerupVote } from "../../../features/game/components/player/FlowerPowerupVote"
import { PyramidConfidenceSelector } from "../../../features/game/components/player/PyramidConfidenceSelector"
import { TargetTeamVote } from "../../../features/game/components/player/TargetTeamVote"
import { PyramidItemButtons } from "../../../features/game/items/PyramidItemButtons"
import { PyramidItemTargetPicker } from "../../../features/game/items/PyramidItemTargetPicker"
import { useItemRegistryStore } from "../../../features/game/items/itemRegistryStore"
import { ChoiceTiles } from "../../../features/game/phone/answers/ChoiceTiles"
import { PhoneHead } from "../../../features/game/phone/PhoneHead"
import { usePhoneGame } from "../../../features/game/phone/phoneGame"
import { PhoneQuestionBoard } from "../../../features/game/phone/PhoneQuestionBoard"
import { PhoneResult } from "../../../features/game/phone/states/PhoneResult"
import { PhoneTeamStanding } from "../../../features/game/phone/states/PhoneTeamStanding"
import { worldExtra, type WorldStatus } from "../../../features/game/phone/worldExtra"
import { useSocket } from "../../../features/game/contexts/socket-context"
import type { TimeBarClock } from "../../../features/game/components/display/TimeBar"
import { usePlayerStore } from "../../../features/game/stores/player"
import { useQuestionStore } from "../../../features/game/stores/question"
import { useScene, type Scene } from "../../../features/theme/scene"
import { resources } from "./locales"

const { lang, dataset } = document.documentElement
const french = lang === "fr"
const long = dataset.phoneRun === "long"
const i18n = createInstance()
void i18n.init({ lng: lang, initAsync: false, resources })

const flower: NonNullable<WorldStatus["flower"]> = {
  gameId: "worlds", teamId: "yellow", questionIndex: 5, revision: "1",
  victoryResolved: false, isWinner: false, winnerTeamIds: [], activeEffects: [],
  growthStage: 8, maxGrowthStage: 10, sunPoints: 0,
}
const pyramid: NonNullable<WorldStatus["pyramid"]> = {
  gameId: "worlds", teamId: "yellow", score: 100, rank: 2, step: 4, stepCount: 9,
  delta: 1, answeredCount: 9, memberCount: 24, itemCounts: { skip: 1, pushDown: 0 }, targetTeamIds: [],
}
const deepSea: NonNullable<WorldStatus["deepSea"]> = {
  gameId: "worlds", playerId: "p", score: 100, rank: 2, streak: 0, progress: 0.5,
}
const quiet: WorldStatus = { flower: null, pyramid: null, pyramidStepCount: null, deepSea: null, aheadOfMe: null }
const result: CommonStatusDataMap["SHOW_RESULT"] = {
  correct: true, message: "game:correct", points: 977, myPoints: 4310, rank: 5, playerCount: 24, aheadOfMe: "Elif",
}

/** The game has one head: a vote brings its own, and the time of a question stands in the head. */
function Preview({ scene, children, flowerStatus = null, both = false, vote = false, clock }: {
  scene: Scene; children: ReactNode; flowerStatus?: WorldStatus["flower"]; both?: boolean; vote?: boolean; clock?: TimeBarClock
}) {
  const { clientId } = useSocket()
  useScene(scene, "phone")
  useLayoutEffect(() => {
    useQuestionStore.getState().setQuestionStates({ current: 6, total: 12 })
    const store = usePlayerStore.getState()
    store.join("worlds")
    store.hydratePyramidPlayerStatus(both ? { ...pyramid, targetTeamIds: ["red"] } : pyramid, "worlds")
    if (flowerStatus) store.setFlowerBattlePlayerStatus(flowerStatus)
    store.setStatus(STATUS.SHOW_RESULT, result)
    const items = useItemRegistryStore.getState()
    items.setCount("worlds", clientId, "skip", both ? 2 : 1)
    items.setCount("worlds", clientId, "push-down", both ? 1 : 0)
    if (both && scene === "reveal") {
      usePhoneGame.setState({ grants: { question: 6, counts: { skip: 3, "push-down": 2 } } })
    }
    return () => {
      store.reset()
      usePhoneGame.getState().reset()
    }
  }, [clientId, flowerStatus, both, scene])

  return (
    <I18nextProvider i18n={i18n}>
      <main data-audience="player" tabIndex={-1} className="flex h-dvh flex-col">
        {!vote && <PhoneHead current={6} total={12} clock={clock} />}
        {children}
      </main>
    </I18nextProvider>
  )
}

function QuestionPreview({ items, lakes }: { items?: boolean; lakes?: boolean }) {
  const question = lakes ? {
    type: "choice" as const,
    question: "Welcher See liegt bei Luzern?",
    answers: ["Vierwaldstättersee", "Vierwaldstätterseeschifffahrtsgesellschaft", "Der grösste See im Kanton Graubünden", "Der See zwischen Biel und Erlach"],
  } : {
    type: "choice" as const,
    question: french ? "Quelle est la capitale de la Suisse ?" : "Wie heisst die Bundesstadt der Schweiz?",
    answers: french ? ["Zurich", "Berne", "Genève", "Bâle"] : ["Zürich", "Bern", "Genf", "Basel"],
  }
  const render = (extra?: ReactNode) => (
    <PhoneQuestionBoard band="yellow" clock={null} progress={lakes ? undefined : { current: 9, total: 24 }} question={question} extra={extra}>
      <ChoiceTiles question={question} prefix="" value={null} onChange={() => {}} onSubmit={() => {}} locked={false} />
    </PhoneQuestionBoard>
  )
  return items ? <PyramidItemButtons board phase={STATUS.SELECT_ANSWER} renderQuestion={render} /> : render()
}

function WorldResultPreview({ world, band }: { world: WorldStatus; band?: Team }) {
  const data = world.deepSea ? { ...result, rank: world.deepSea.rank } : result
  return <PhoneResult data={data} questionNumber={6} band={band} world={worldExtra(world)} />
}

function PowerPreview({ offerType = "fertilizer,umbrella_shield,locust_swarm" }: { offerType?: string }) {
  const [offer] = useState(() => ({
    id: "world-power", offerType, expiresAt: Date.now() + 11_000,
  }))
  return <FlowerPowerupVote board mode="flowerBattle" offer={offer} />
}

function TargetPreview() {
  const [deadlineAtServerMs] = useState(() => Date.now() + 12_000)
  return (
    <TargetTeamVote board mode="flowerBattle" selection={{
      offerId: "world-target", optionId: "acid_rain", targetVote: { deadlineAtServerMs, candidates: [
        { teamId: "red", shielded: false, selectable: true },
        { teamId: "blue", shielded: true, selectable: true },
        { teamId: "green", shielded: false, selectable: false },
      ] },
    }} />
  )
}

const standing = { rank: 2, points: long ? 1234567 : 31905, teamAhead: "red" as const }

export const boards: Record<string, () => JSX.Element> = {
  "73-team-question": () => <Preview scene="question"><QuestionPreview /></Preview>,
  "74-team-result": () => <Preview scene="reveal"><WorldResultPreview world={quiet} band="yellow" /></Preview>,
  "75-team-standing": () => <Preview scene="ranking"><PhoneTeamStanding standing={standing} team="yellow" /></Preview>,
  "76-flower-result": () => (
    <Preview scene="reveal" flowerStatus={flower}><PhoneTeamStanding standing={null} team="yellow">
      <WorldResultPreview world={{ ...quiet, flower }} band="yellow" />
    </PhoneTeamStanding></Preview>
  ),
  "76-flower-team-standing": () => (
    <Preview scene="ranking">
      <PhoneTeamStanding standing={standing} team="yellow" world={worldExtra({ ...quiet, flower })} />
    </Preview>
  ),
  "77-power-vote": () => <Preview vote scene="reveal" flowerStatus={flower}><PowerPreview /></Preview>,
  "77-power-vote-rest": () => <Preview vote scene="reveal" flowerStatus={flower}><PowerPreview offerType="sunbeam,acid_rain,umbrella_shield" /></Preview>,
  "78-target-vote": () => <Preview vote scene="reveal"><TargetPreview /></Preview>,
  "78-pyramid-target": () => (
    <Preview vote scene="question"><PyramidItemTargetPicker board isOpen candidates={[{ name: "red", effects: [] }]}
      onSelect={() => {}} onClose={() => {}} /></Preview>
  ),
  "79-pyramid-result": () => <Preview scene="reveal"><WorldResultPreview world={{ ...quiet, pyramid }} band="yellow" /></Preview>,
  "79-pyramid-jokers": () => (
    <Preview scene="reveal" both>
      <PhoneResult data={{ ...result, achievements: ["streak_3"] }} questionNumber={6} band="yellow" world={worldExtra({ ...quiet, pyramid })} />
    </Preview>
  ),
  "80-joker": () => <Preview scene="question"><QuestionPreview items /></Preview>,
  "80-joker-long": () => <Preview scene="question" both clock={{ seconds: 25, total: 30, endsAt: Date.now() + 25_000 }}><QuestionPreview items lakes /></Preview>,
  "81-confidence": () => <Preview vote scene="question"><PyramidConfidenceSelector board
    clock={{ seconds: 7, total: 12, endsAt: Date.now() + 7_000 }} /></Preview>,
  "82-deep-sea": () => <Preview scene="reveal"><WorldResultPreview world={{ ...quiet, deepSea, aheadOfMe: "Elif" }} /></Preview>,
}
