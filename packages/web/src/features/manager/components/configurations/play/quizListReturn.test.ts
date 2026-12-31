import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { expect, it } from "vitest"

import { rememberQuizList, takeQuizListReturn } from "./quizListReturn"

it("restores the list only once, and forgets it even if the same account signs back in", () => {
  const list = {
    search: "Geo", sortKey: "name-asc", selectedId: "q2", scrollAnchor: "q1",
    section: "active", activeFilterId: 7,
  } as const
  useManagerStore.setState({ username: "ada" })
  rememberQuizList(list)
  expect(takeQuizListReturn()).toEqual(list)
  expect(takeQuizListReturn()).toBeUndefined()

  rememberQuizList(list)
  useManagerStore.setState({ username: "grace" })
  useManagerStore.setState({ username: "ada" })
  expect(takeQuizListReturn()).toBeUndefined()
  rememberQuizList(list)
  useManagerStore.getState().logout()
  useManagerStore.setState({ username: "ada" })
  expect(takeQuizListReturn()).toBeUndefined()
})
