import type { SVGProps } from "react"

/**
 * LocustSwarmIcon — power-up SVG set (Heuschreckenschwarm).
 *
 * Comic-stilised locust in a mid-hop pose: oval body, round head with two
 * antennae, an angled wing, and the characteristic bent hind leg. Inherits
 * `stroke="currentColor"` so the calling vote-button can colorise it via
 * Tailwind classes (e.g. `text-accent-tint`). Mirrors the carrier contract
 * of `POWERUP_ICONS` (packages/.../flower-battle.types.ts).
 */
export default function LocustSwarmIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {/* Body */}
      <ellipse cx="11" cy="13" rx="6" ry="3" />
      {/* Head */}
      <circle cx="17" cy="11" r="2" />
      {/* Antennae */}
      <path d="M18 9.5 L19.5 7.5" />
      <path d="M19 10.5 L21 9.5" />
      {/* Wing */}
      <path d="M8 11 Q11 8 15 10" />
      {/* Bent hind leg (jump pose) */}
      <path d="M7 14 Q4 15 4 18" />
      <path d="M4 18 L2 20" />
      {/* Front legs */}
      <path d="M13 15 L12 18" />
      <path d="M9 15 L8 18" />
    </svg>
  )
}
