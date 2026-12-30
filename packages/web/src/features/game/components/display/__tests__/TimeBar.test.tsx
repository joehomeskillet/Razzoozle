import { cleanup, find, findAll, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { useLayoutEffect } from "react"
import { TimeBar, useTimeBarClock } from "../TimeBar"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const fill = () => find((p) => p["data-testid"] === "time-bar-fill")
const digits = () => find((p) => p.role === "timer")

beforeEach(setupDom)

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  useThemeStore.setState(useThemeStore.getInitialState())
})

describe("TimeBar", () => {
  it.each([3, 5])("keeps a %i-second phase in the normal colour", (total) => {
    render(<TimeBar seconds={1} total={total} />)
    expect(digits()["data-urgent"]).toBeUndefined()
    expect(fill().className).toContain("bg-brand-primary")
  })

  it("commits the full reading time as soon as the phase begins", () => {
    const committed: number[] = []
    function ReadingPhase({ total }: { total: number }) {
      const clock = useTimeBarClock(total)
      useLayoutEffect(() => { if (total > 0) committed.push(clock.seconds) }, [total, clock.seconds])
      return <TimeBar {...clock} />
    }

    vi.useFakeTimers()
    render(<ReadingPhase total={0} />)
    render(<ReadingPhase total={3} />)
    expect(committed).toEqual([3])
    expect(fill().style.transform).toBe("scaleX(0)")
  })

  it("fills to the right in seconds under reduced motion and marks the last five", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }))
    render(<TimeBar seconds={20} total={20} />)
    expect(fill().style.transform).toBe("scaleX(0)")
    expect(fill().style.animationDuration).toBeUndefined()
    expect(fill().className).toContain("origin-left")
    expect(digits()["aria-live"]).toBe("off")

    render(<TimeBar seconds={10} total={20} />)
    expect(fill().style.transform).toBe("scaleX(0.5)")
    render(<TimeBar seconds={6} total={20} />)
    expect(digits()["data-urgent"]).toBeUndefined()
    render(<TimeBar seconds={5} total={20} />)
    expect(digits()["data-urgent"]).toBe(true)
    expect(digits().className).toContain("font-extrabold")
    expect(digits().children).toBe("5 s")
    render(<TimeBar seconds={0} total={20} />)
    expect(fill().style.transform).toBe("scaleX(1)")
    render(<TimeBar seconds={0} total={0} />)
    expect(findAll((p) => p.role === "timer" || p["data-testid"] === "time-bar-track")).toHaveLength(0)
  })

  it("joins at the exact server position and restarts only for time changes", () => {
    vi.useFakeTimers()
    vi.setSystemTime(100_000)
    render(<TimeBar seconds={10} total={20} endsAt={109_500} />)
    expect(fill().style.animationDelay).toBe("-10500ms")
    vi.setSystemTime(101_000)
    render(<TimeBar seconds={9} total={20} endsAt={109_500} />)
    expect(fill().style.animationDelay).toBe("-10500ms")
    render(<TimeBar seconds={19} total={30} endsAt={119_500} />)
    expect(fill().style.animationDuration).toBe("30000ms")
    expect(fill().style.animationDelay).toBe("-11500ms")
    render(<TimeBar seconds={9} total={20} endsAt={109_500} />)
    expect(fill().style.animationDuration).toBe("20000ms")
    expect(fill().style.animationDelay).toBe("-11500ms")
    render(<TimeBar seconds={9} total={20} endsAt={109_500} paused />)
    expect(fill().style.animationPlayState).toBe("paused")
    vi.setSystemTime(104_000)
    render(<TimeBar seconds={9} total={20} endsAt={112_500} />)
    expect(fill().style.animationDelay).toBe("-11500ms")
    expect(fill().style.animationPlayState).toBeUndefined()
  })

  it.each(["calm", "off"] as const)("steps with the %s motion setting", (motionMode) => {
    useThemeStore.setState((state) => ({ theme: { ...state.theme, motionMode } }))
    render(<TimeBar seconds={4} total={20} />)
    expect(fill().style.animationDuration).toBeUndefined()
    expect(fill().style.transform).toBe("scaleX(0.8)")
  })
})
