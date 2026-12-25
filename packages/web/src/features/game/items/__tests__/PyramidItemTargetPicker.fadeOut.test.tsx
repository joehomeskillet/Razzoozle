import {
  cleanup,
  click,
  find,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ReactNode } from "react"
import { afterEach, expect, it, vi } from "vitest"
import PyramidItemTargetPicker from "../PyramidItemTargetPicker"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

// A closed dialog stays mounted here, as during its fade-out.
vi.mock("@radix-ui/react-alert-dialog", () => {
  const pass = ({ children }: { children?: ReactNode }) => children
  return { Root: pass, Portal: pass, Overlay: () => null, Content: pass, Cancel: pass }
})

afterEach(cleanup)

it("spends the item once and never while it fades out", () => {
  setupDom()
  const onSelect = vi.fn()
  const picker = (isOpen: boolean) => (
    <PyramidItemTargetPicker
      isOpen={isOpen}
      candidates={[{ name: "red" } as never]}
      onSelect={onSelect}
      onClose={() => {}}
    />
  )
  const team = () => find((p) => p["data-testid"] === "flb-target-option-red")

  render(picker(true))
  void click(team())
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("red")

  render(picker(false))
  void click(team())
  expect(onSelect).toHaveBeenCalledOnce()
})
