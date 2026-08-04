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

const Sparkle4 = ({ className, style }: SvgStyleProps) => (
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

const BRAND_ELS: BrandEl[] = [
  { kind: "sparkle4", cls: "cb-brand-sparkle cb-brand-sparkle--a", style: { top: "8%", left: "6%", width: "2rem", height: "2rem", color: "var(--brand-star-sparkle)", opacity: 0.55, animationDelay: "0s" } },
  { kind: "star", cls: "cb-brand-sparkle cb-brand-sparkle--b", style: { top: "14%", right: "9%", width: "1.5rem", height: "1.5rem", color: "var(--brand-star-iris)", opacity: 0.4, animationDelay: ".6s" } },
  { kind: "bubble", cls: "cb-brand-bubble cb-brand-bubble--fast", style: { top: "42%", left: "4%", width: "2.5rem", height: "2.5rem", opacity: 0.5, animationDelay: "1s" }, tint: "var(--brand-star-bubble-cyan)" },
  { kind: "sparkle4", cls: "cb-brand-sparkle cb-brand-sparkle--a", style: { top: "60%", right: "6%", width: "1.75rem", height: "1.75rem", color: "var(--brand-star-sparkle)", opacity: 0.45, animationDelay: "1.4s" } },
  { kind: "star", cls: "cb-brand-sparkle cb-brand-sparkle--b", style: { bottom: "12%", left: "10%", width: "2rem", height: "2rem", color: "var(--brand-star-iris)", opacity: 0.5, animationDelay: ".3s" } },
  { kind: "bubble", cls: "cb-brand-bubble cb-brand-bubble--slow", style: { bottom: "8%", right: "14%", width: "2.25rem", height: "2.25rem", opacity: 0.4, animationDelay: "2s" }, tint: "var(--brand-star-bubble-coral)" },
  { kind: "sparkle4", cls: "cb-brand-sparkle cb-brand-sparkle--a", style: { top: "22%", right: "22%", width: "1.25rem", height: "1.25rem", color: "var(--brand-star-sparkle)", opacity: 0.35, animationDelay: "2.2s" } },
  { kind: "bubble", cls: "cb-brand-bubble cb-brand-bubble--fast", style: { bottom: "30%", left: "16%", width: "1.5rem", height: "1.5rem", opacity: 0.4, animationDelay: "1.8s" }, tint: "var(--brand-star-bubble-pink)" },
]

interface Props {
  speed?: number
  intensity?: number
  iconCount?: number
  color?: string
  motif?: "academy" | "brand"
}

const CreamBackdrop = ({
  speed = 1,
  intensity = 1,
  iconCount = 12,
  color = "",
  motif = "academy",
}: Props) => {
  if (motif === "brand") {
    return (
      <div
        aria-hidden
        data-testid="cream-backdrop-brand"
        className="cream-backdrop pointer-events-none fixed inset-0 -z-10 overflow-hidden"
        style={
          {
            opacity: intensity,
            "--cb-speed": speed,
          } as CSSProperties
        }
      >
        <span
          className="cb-brand-bubble cb-brand-bubble--slow"
          style={{ top: "-10%", left: "-8%", width: "18rem", height: "18rem", background: "var(--brand-star-backdrop-cyan)" }}
          aria-hidden
        />
        <span
          className="cb-brand-bubble cb-brand-bubble--fast"
          style={{ bottom: "-12%", right: "-6%", width: "16rem", height: "16rem", background: "var(--brand-star-backdrop-coral)" }}
          aria-hidden
        />
        {BRAND_ELS.map((el, i) => {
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
