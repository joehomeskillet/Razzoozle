import {
  GraduationCap, BookOpen, Lightbulb, Pencil, Atom, FlaskConical,
  Brain, Globe, Calculator, Sigma, Compass, Microscope,
} from "lucide-react"
import type { CSSProperties, SVGProps } from "react"

const ICONS: { I: typeof GraduationCap; cls: string; style: CSSProperties }[] = [
  { I: GraduationCap, cls: "cb-ico cb-fa", style: { top: "7%", left: "5%", width: "5.5rem", color: "var(--color-primary)" } },
  { I: BookOpen, cls: "cb-ico cb-fb", style: { top: "12%", right: "7%", width: "5rem", color: "var(--color-accent)" } },
  { I: Lightbulb, cls: "cb-ico cb-fc", style: { top: "45%", right: "4%", width: "4.5rem", color: "var(--color-primary)" } },
  { I: Pencil, cls: "cb-ico cb-fb", style: { bottom: "9%", left: "7%", width: "5rem", color: "var(--color-accent)" } },
  { I: Atom, cls: "cb-ico cb-fa", style: { bottom: "8%", right: "6%", width: "6rem", color: "var(--color-primary)" } },
  { I: FlaskConical, cls: "cb-ico cb-fc", style: { top: "47%", left: "4%", width: "4.5rem", color: "var(--color-accent)" } },
  { I: Brain, cls: "cb-ico cb-fb", style: { top: "21%", left: "25%", width: "4rem", color: "var(--color-primary)" } },
  { I: Globe, cls: "cb-ico cb-fa", style: { bottom: "6%", left: "45%", width: "4.5rem", color: "var(--color-accent)" } },
  { I: Calculator, cls: "cb-ico cb-fc", style: { top: "30%", right: "25%", width: "3.6rem", color: "var(--color-primary)" } },
  { I: Sigma, cls: "cb-ico cb-fa", style: { top: "63%", left: "21%", width: "3.8rem", color: "var(--color-accent)" } },
  { I: Compass, cls: "cb-ico cb-fb", style: { top: "6%", right: "31%", width: "3.6rem", color: "var(--color-primary)" } },
  { I: Microscope, cls: "cb-ico cb-fc", style: { bottom: "27%", right: "15%", width: "4rem", color: "var(--color-accent)" } },
]

type SvgStyleProps = Pick<SVGProps<SVGSVGElement>, "className" | "style">

export const Sparkle4 = ({ className, style }: SvgStyleProps) => (
  <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden focusable="false">
    <path d="M12 2 L14.5 9.5 L22 12 L14.5 14.5 L12 22 L9.5 14.5 L2 12 L9.5 9.5 Z" fill="currentColor" />
  </svg>
)

const MiniStar = ({ className, style }: SvgStyleProps) => (
  <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden focusable="false">
    <path d="M12 2 L14.9 8.6 L22 9.3 L16.7 13.9 L18.2 21 L12 17.3 L5.8 21 L7.3 13.9 L2 9.3 L9.1 8.6 Z" fill="currentColor" />
  </svg>
)

const MiniBubble = ({ className, style, tint }: SvgStyleProps & { tint: string }) => (
  <svg viewBox="0 0 40 40" className={className} style={style} aria-hidden focusable="false">
    <circle cx="20" cy="20" r="18" fill={tint} />
    <ellipse cx="14" cy="13" rx="6" ry="4" fill="white" opacity="0.4" transform="rotate(-20 14 13)" />
  </svg>
)

type BrandEl =
  | { kind: "sparkle4" | "star"; cls: string; style: CSSProperties }
  | { kind: "bubble"; cls: string; style: CSSProperties; tint: string }

// Negative delays: every element starts inside its loop instead of waiting, still,
// for its turn and then jumping to the first keyframe.
const BRAND_ELS: BrandEl[] = [
  { kind: "sparkle4", cls: "cb-brand-sparkle cb-brand-sparkle--a", style: { top: "8%", left: "6%", width: "2rem", height: "2rem", color: "var(--brand-star-sparkle)", opacity: 0.55, animationDelay: "0s" } },
  { kind: "star", cls: "cb-brand-sparkle cb-brand-sparkle--b", style: { top: "14%", right: "9%", width: "1.5rem", height: "1.5rem", color: "var(--brand-star-iris)", opacity: 0.4, animationDelay: "-0.6s" } },
  { kind: "bubble", cls: "cb-brand-bubble cb-brand-bubble--fast", style: { top: "42%", left: "4%", width: "2.5rem", height: "2.5rem", opacity: 0.5, animationDelay: "-1s" }, tint: "var(--brand-star-bubble-cyan)" },
  { kind: "sparkle4", cls: "cb-brand-sparkle cb-brand-sparkle--a", style: { top: "60%", right: "6%", width: "1.75rem", height: "1.75rem", color: "var(--brand-star-sparkle)", opacity: 0.45, animationDelay: "-1.4s" } },
  { kind: "star", cls: "cb-brand-sparkle cb-brand-sparkle--b", style: { bottom: "12%", left: "10%", width: "2rem", height: "2rem", color: "var(--brand-star-iris)", opacity: 0.5, animationDelay: "-0.3s" } },
  { kind: "bubble", cls: "cb-brand-bubble cb-brand-bubble--slow", style: { bottom: "8%", right: "14%", width: "2.25rem", height: "2.25rem", opacity: 0.4, animationDelay: "-2s" }, tint: "var(--brand-star-bubble-coral)" },
  { kind: "sparkle4", cls: "cb-brand-sparkle cb-brand-sparkle--a", style: { top: "22%", right: "22%", width: "1.25rem", height: "1.25rem", color: "var(--brand-star-sparkle)", opacity: 0.35, animationDelay: "-2.2s" } },
  { kind: "bubble", cls: "cb-brand-bubble cb-brand-bubble--fast", style: { bottom: "30%", left: "16%", width: "1.5rem", height: "1.5rem", opacity: 0.4, animationDelay: "-1.8s" }, tint: "var(--brand-star-bubble-pink)" },
]

// Presenter-stage dosage ("stage"): the lobby is a projected beamer/TV screen
// where PIN + QR must dominate, so the decoration gets larger but calmer —
// six elements instead of eight, all pushed into the outer edge band so the
// central content zone (spec: ~44rem) stays clean. 5.5rem clears the toolbar.
const BRAND_ELS_STAGE: BrandEl[] = [
  { kind: "sparkle4", cls: "cb-brand-sparkle cb-brand-sparkle--a", style: { top: "max(9%, 5.5rem)", left: "4%", width: "2.75rem", height: "2.75rem", color: "var(--brand-star-sparkle)", opacity: 0.5, animationDelay: "0s" } },
  { kind: "star", cls: "cb-brand-sparkle cb-brand-sparkle--b", style: { top: "16%", right: "5%", width: "2rem", height: "2rem", color: "var(--brand-star-iris)", opacity: 0.4, animationDelay: "-0.8s" } },
  { kind: "bubble", cls: "cb-brand-bubble cb-brand-bubble--slow", style: { top: "52%", left: "3%", width: "3rem", height: "3rem", opacity: 0.45, animationDelay: "-1.2s" }, tint: "var(--brand-star-bubble-cyan)" },
  { kind: "sparkle4", cls: "cb-brand-sparkle cb-brand-sparkle--b", style: { bottom: "12%", right: "4%", width: "3rem", height: "3rem", color: "var(--brand-star-sparkle)", opacity: 0.45, animationDelay: "-1.6s" } },
  { kind: "bubble", cls: "cb-brand-bubble cb-brand-bubble--fast", style: { bottom: "24%", left: "6%", width: "2.25rem", height: "2.25rem", opacity: 0.4, animationDelay: "-2.4s" }, tint: "var(--brand-star-bubble-coral)" },
  { kind: "sparkle4", cls: "cb-brand-sparkle cb-brand-sparkle--a", style: { top: "max(12%, 5.5rem)", right: "30%", width: "1.5rem", height: "1.5rem", color: "var(--brand-star-sparkle)", opacity: 0.35, animationDelay: "-2s" } },
]

// Player-phone dosage ("phone"): the join/answer screen on a 375-430px
// handset. Game content (PIN entry, question, answers) must own the whole
// viewport, so this tier drops the two large corner backdrop bubbles
// entirely and keeps only a sparse edge-band scatter — three small sparkles
// plus one small bubble, all pinned to the outer ~12% band so the center
// stays completely clear. Nothing here moves: an endless animation keeps the GPU
// of an old phone awake for a drift nobody sees.
const BRAND_ELS_PHONE: BrandEl[] = [
  { kind: "sparkle4", cls: "absolute", style: { top: "6%", left: "7%", width: "1.5rem", height: "1.5rem", color: "var(--brand-star-sparkle)", opacity: 0.4 } },
  { kind: "star", cls: "absolute", style: { top: "7%", right: "8%", width: "1.25rem", height: "1.25rem", color: "var(--brand-star-iris)", opacity: 0.35 } },
  { kind: "sparkle4", cls: "absolute", style: { bottom: "6%", right: "9%", width: "1.5rem", height: "1.5rem", color: "var(--brand-star-sparkle)", opacity: 0.4 } },
  { kind: "bubble", cls: "absolute", style: { bottom: "7%", left: "8%", width: "1.5rem", height: "1.5rem", opacity: 0.35 }, tint: "var(--brand-star-bubble-cyan)" },
]

interface Props {
  still?: boolean
  speed?: number
  intensity?: number
  iconCount?: number
  color?: string
  motif?: "academy" | "brand"
  // Brand dosage: "full" (login hero), "stage" (presenter lobby), or "phone"
  //  (player handset — sparse edge dressing, center stays clear). 
  brandDensity?: "full" | "stage" | "phone"
}

const CreamBackdrop = ({
  still = false,
  speed = 1,
  intensity = 1,
  iconCount = 12,
  color = "",
  motif = "academy",
  brandDensity = "full",
}: Props) => {
  if (motif === "brand") {
    const stage = brandDensity === "stage"
    const phone = brandDensity === "phone"
    const els = stage ? BRAND_ELS_STAGE : phone ? BRAND_ELS_PHONE : BRAND_ELS
    return (
      <div
        aria-hidden
        data-still={still || undefined}
        data-testid="cream-backdrop-brand"
        data-density={brandDensity}
        className="cream-backdrop pointer-events-none fixed inset-0 -z-10 overflow-hidden"
        style={
          {
            opacity: intensity,
            "--cb-speed": speed,
          } as CSSProperties
        }
      >
        {!phone && (
          <>
            <span
              className="cb-brand-bubble cb-brand-bubble--slow"
              style={{ top: "-10%", left: "-8%", width: stage ? "22rem" : "18rem", height: stage ? "22rem" : "18rem", background: "var(--brand-star-backdrop-cyan)" }}
              aria-hidden
            />
            <span
              className="cb-brand-bubble cb-brand-bubble--fast"
              style={{ bottom: "-12%", right: "-6%", width: stage ? "18rem" : "16rem", height: stage ? "18rem" : "16rem", background: "var(--brand-star-backdrop-coral)" }}
              aria-hidden
            />
          </>
        )}
        {els.map((el, i) => {
          if (el.kind === "sparkle4") return <Sparkle4 key={i} className={el.cls} style={el.style} />
          if (el.kind === "star") return <MiniStar key={i} className={el.cls} style={el.style} />
          if (el.kind === "bubble") return <MiniBubble key={i} className={el.cls} style={el.style} tint={el.tint} />
          return null
        })}
      </div>
    )
  }

  return (
    <div
      aria-hidden
      data-still={still || undefined}
      className="cream-backdrop pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      style={
        {
          opacity: intensity,
          "--cb-speed": speed,
          ...(color ? { "--cb-color": color } : {}),
        } as CSSProperties
      }
    >
      <span className="cb-blob cb-blob--a" />
      <span className="cb-blob cb-blob--b" />
      <span className="cb-blob cb-blob--c" />
      {ICONS.slice(0, iconCount).map(({ I, cls, style }, i) => (
        <I
          key={i}
          className={cls}
          style={{ ...style, ...(color ? { color } : {}) }}
          strokeWidth={1.5}
          aria-hidden
        />
      ))}
    </div>
  )
}

export default CreamBackdrop
