// The drawings on the views for trouble and waiting. Each view is the real one; only the
// router, the gesture (it loads its file) and the translations are stand-ins.
import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import AnimatedErrorPage from "@razzoozle/web/components/AnimatedErrorPage"
import { storyOfflineLight } from "@razzoozle/web/features/characters/art/story"
import { ExperiencePauseNotice } from "@razzoozle/web/features/game/components/display/ExperiencePauseNotice"
import { WaitingFigure } from "@razzoozle/web/features/game/components/display/WaitingFigure"
import { ConnectionLost, ConnectionQuiet, LostNotice } from "@razzoozle/web/features/game/phone/ConnectionNotice"
import { forgetPause, observePause } from "@razzoozle/web/features/game/utils/pauseWitness"
import { PhoneNotice } from "@razzoozle/web/features/game/phone/PhoneNotice"
import type { NoticeId } from "@razzoozle/web/features/game/phone/notices"
import SubmitSuccessCard from "@razzoozle/web/features/submission/SubmitPage/SubmitSuccessCard"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// A static render reads the initial state of the real store, so the theme is a stand-in.
const store = vi.hoisted(() => ({ theme: {} as Theme }))
vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: Object.assign(
    (select: (state: { theme: Theme }) => unknown) => select(store),
    { getState: () => store, subscribe: () => () => {} },
  ),
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "de" } }),
}))
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))
vi.mock("@razzoozle/web/features/characters/CharacterGesture", () => ({
  CharacterGesture: ({ name, className }: { name: string, className?: string }) => <i data-gesture={name} className={className} />,
}))
vi.mock("@razzoozle/web/components/Background", () => ({
  default: ({ children }: { children?: ReactNode }) => children,
}))
const scene = vi.hoisted(() => ({ height: 120 }))
vi.mock("@razzoozle/web/components/landscapeFit", async (original) => ({
  ...(await original<typeof import("@razzoozle/web/components/landscapeFit")>()),
  useLandscapeHeight: () => scene.height,
}))
vi.mock("@razzoozle/web/features/game/phone/FitText", () => ({
  FitText: ({ text }: { text: string }) => <span>{text}</span>,
}))

beforeEach(() => {
  forgetPause()
  observePause(false)
  observePause(true)
  store.theme = DEFAULT_THEME
  scene.height = 120
})

const draw = (node: ReactNode) => renderToStaticMarkup(node)
/** The drawings and gestures of a view, in order. */
const drawings = (html: string) => [...html.matchAll(/<img[^>]*? src="([^"]*)"|data-gesture="([^"]*)"/g)]
  .map(([, src, gesture]) => src?.replaceAll("&#x27;", "'").replaceAll("&amp;", "&") ?? gesture)
const src = (address: string) => drawings(draw(<img src={address} />))[0]
const figures = (characterMode: "off" | "reduced" | "full") => {
  store.theme = { ...DEFAULT_THEME, characterMode }
}

describe("phone notices", () => {
  it("a crash keeps the alert when the phone figure is off", () => {
    const html = draw(<PhoneNotice id="crash" />)
    expect(html).toContain('aria-hidden="true"')
    figures("off")
    const plain = draw(<PhoneNotice id="crash" />)
    expect(plain).not.toContain('aria-hidden="true"')
    expect(plain).toContain('role="alert"')
  })

  it.each(["late", "otherTab", "kicked", "ended", "gone"] satisfies NoticeId[])("%s stays without a figure", (id) => {
    expect(drawings(draw(<PhoneNotice id={id} />))).toEqual([])
  })

  // Raz and Zoo themselves need a browser: phoneBounds.figures.spec.ts.
  it("the break keeps the place of the landscape", () => {
    expect(draw(<PhoneNotice id="paused" />)).toContain("data-landscape")
  })
})

describe("lost connection on a phone", () => {
  const lost = (quiet: boolean) => draw(
    <ConnectionQuiet value={quiet}><ConnectionLost value><LostNotice /></ConnectionLost></ConnectionQuiet>,
  )

  it("shows the cable with the light ground only while no question is open", () => {
    // Where the landscape stands, the cable takes its place, and only when it shows.
    const covered = lost(true)
    expect(drawings(covered)).toEqual([src(storyOfflineLight)])
    expect(covered).toContain('data-testid="lost-picture"')
    expect(covered).toContain("hidden [@media(min-height:700px)]:block")
    scene.height = 0
    const html = lost(true)
    expect(drawings(html)).toEqual([src(storyOfflineLight)])
    expect(html).toContain("[@media(min-height:700px)]:block")
    expect(drawings(lost(false))).toEqual([])
  })
})

describe("pause on the stage", () => {
  it("stands on the night without a card in a classic game, with a large figure that moves once", () => {
    const html = draw(<ExperiencePauseNotice inline />)
    expect(drawings(html)).toEqual([])
    expect(html).toContain('data-testid="stage-pause-figure"')
    expect(html).toContain("figure-plays")
    expect(html).not.toContain("bg-surface")
  })

  it("stands still without motion", () => {
    store.theme = { ...DEFAULT_THEME, motionMode: "calm" }
    const html = draw(<ExperiencePauseNotice inline />)
    expect(html).toContain('data-testid="stage-pause-figure"')
    expect(html).not.toContain("figure-plays")
  })

  it("uses the large pause figure and yellow host action over a game world", () => {
    const html = draw(<ExperiencePauseNotice overScene onResume={async () => {}} />)
    expect(drawings(html)).toEqual([])
    expect(html).toContain('data-testid="stage-pause-figure"')
    expect(html).toContain("bg-(--sonne)")
    expect(html).toContain('data-testid="resume-game"')
    expect(draw(<ExperiencePauseNotice onResume={async () => {}} />)).toContain('data-testid="resume-game"')
  })

  it("keeps the pause heading on the night when figures are off", () => {
    figures("off")
    const html = draw(<ExperiencePauseNotice inline />)
    expect(drawings(html)).toEqual([])
    expect(html).not.toContain("bg-surface")
    expect(html).toContain("<h2")
    expect(html).not.toContain('data-testid="stage-pause-figure"')
    expect(draw(<ExperiencePauseNotice overScene />)).toContain("bg-scene-bg")
  })

  it("shows the still of a pause that was already on", () => {
    forgetPause()
    observePause(true)
    const stage = draw(<ExperiencePauseNotice inline />)
    expect(stage).toContain('data-testid="stage-pause-figure"')
    expect(stage).not.toContain("figure-plays")
  })
})

describe("waiting for a game", () => {
  it("keeps the heading and shows the ring when figures are turned off", () => {
    const html = draw(<WaitingFigure />)
    expect(html).toContain('data-testid="stage-waiting-figure"')
    expect(html).toContain("figure-plays")
    figures("reduced")
    const still = draw(<WaitingFigure />)
    expect(still).toContain('data-testid="stage-waiting-figure"')
    expect(still).not.toContain("figure-plays")
    figures("off")
    const plain = draw(<WaitingFigure />)
    expect(plain).toContain("<h1")
    expect(plain).not.toContain('data-testid="stage-waiting-figure"')
    // The ring takes its place, silent: the words already say it.
    expect(plain).toMatch(/aria-hidden="true"[^>]*><svg [^>]*animate-loader/u)
    expect(html + still).not.toContain("animate-loader")
  })
})

describe("thanks and error pages", () => {
  it("thanks with a decorative scene that can be switched off", () => {
    for (const phone of [true, false]) {
      const view = <SubmitSuccessCard name="Lena" onReset={() => {}} phone={phone} />
      figures("full")
      expect(draw(view)).toContain('aria-hidden="true"')
      figures("off")
      expect(draw(view)).not.toContain('aria-hidden="true"')
      expect(draw(view)).toContain("submit:success.title")
    }
  })

  it.each(["notFound", "client", "server", "generic"] as const)("the %s page of the console shows a still drawing", (variant) => {
    expect(draw(<AnimatedErrorPage variant={variant} />)).toContain('data-figures="duo"')
    figures("off")
    expect(draw(<AnimatedErrorPage variant={variant} />)).not.toContain("data-figures")
  })
})
