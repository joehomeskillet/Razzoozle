/**
 * TrophySticker: the static card (540 × 675, Tafel 89) for the top 1–3 players, snapshotted
 * to PNG by `useStickerExport` (modern-screenshot, SVG foreignObject).
 *
 * The capture takes one frame: no motion, no animation, no transition. Sizes are fixed px,
 * colours are read from the theme's CSS variables and written inline. Rubik is loaded and
 * embedded by `rasterize`.
 */

import { DEFAULT_THEME, getCustomAppTitle, getCustomLogo } from "@razzoozle/common/types/theme"
import wordmark from "@razzoozle/web/assets/logo.svg?raw"
import { safeHex } from "@razzoozle/web/features/game/utils/color"
import { gameNumberFormat } from "@razzoozle/web/features/game/utils/score"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

// ─── Props (contract) ─────────────────────────────────────────────────────────

export interface TrophyStickerProps {
  rank: 1 | 2 | 3
  name: string
  points: number
  subject: string
  /** Kept for the callers; Tafel 89 shows no trophies. */
  achievements?: string[]
  /** Everyone who played; left out when unknown. */
  playerCount?: number
}

const FONT_STACK = '"Rubik Variable", system-ui, sans-serif'
// A long name takes a smaller size and wraps; nothing is cut off.
const LONG_NAME = 24

// ─── Component ────────────────────────────────────────────────────────────────

const TrophySticker = ({ rank, name, points, subject, playerCount }: TrophyStickerProps) => {
  const { t, i18n } = useTranslation()
  const format = gameNumberFormat(i18n?.language)
  const theme = useThemeStore((s) => s.theme)
  const root = useRef<HTMLDivElement>(null)
  const [colors, setColors] = useState(() => ({
    background: safeHex(theme.accentColor, DEFAULT_THEME.accentColor),
    color: DEFAULT_THEME.colorPrimary,
  }))

  useEffect(() => {
    // The test DOM has no computed styles.
    if (!root.current || typeof getComputedStyle !== "function") return
    const css = getComputedStyle(root.current)
    const read = (token: string) => css.getPropertyValue(token).trim()
    setColors((fallback) => ({
      background: read("--color-accent") || fallback.background,
      color: read("--accent-contrast-text") || fallback.color,
    }))
  }, [theme])

  // The rank is the one big numeral; the sentence around it keeps its word order.
  const [before, after = ""] = t("game:phone.sticker.place", { name, rank: "\n" }).split("\n")
  const score = t(`game:phone.sticker.${playerCount ? "ofPoints" : "points"}`, {
    count: points,
    points: format(points),
    total: playerCount && format(playerCount),
  })

  const title = getCustomAppTitle(theme.appTitle)
  const logo = getCustomLogo(theme.logo)
  const [failed, setFailed] = useState<string>()
  const long = name.length > LONG_NAME
  const headline = { margin: 0, fontSize: long ? "36px" : "46px", fontWeight: 600, lineHeight: 1.1 }
  const sentence = { margin: 0, fontSize: "28px", fontWeight: 500, lineHeight: 1.25 }

  let brand = (
    <span
      className="block w-45 [&_.auge]:fill-surface [&_.wort]:fill-current [&_svg]:block [&_svg]:h-auto [&_svg]:w-full"
      dangerouslySetInnerHTML={{ __html: wordmark }}
    />
  )
  if (logo && failed !== logo) {
    brand = (
      <img
        src={logo}
        alt={title || "Razzoozle"}
        onError={() => setFailed(logo)}
        crossOrigin="anonymous"
        style={{ height: "48px", maxWidth: "200px", width: "auto", objectFit: "contain" }}
      />
    )
  } else if (title || logo) {
    brand = <span style={{ fontSize: "24px", fontWeight: 700 }}>{title || "Razzoozle"}</span>
  }

  return (
    <div
      ref={root}
      id="trophy-sticker-capture"
      style={{
        width: "540px",
        height: "675px",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        padding: "36px",
        overflow: "hidden",
        overflowWrap: "anywhere",
        textAlign: "left",
        fontFamily: FONT_STACK,
        ...colors,
      }}
    >
      <p style={headline}>{before.trim()}</p>
      <p
        style={{
          margin: 0,
          flex: "1 1 0%",
          minHeight: 0,
          display: "flex",
          alignItems: "center",
          overflow: "hidden",
          fontSize: long ? "180px" : "260px",
          fontWeight: 700,
          lineHeight: 1,
        }}
      >
        {rank}
      </p>
      {after.trim() && <p style={headline}>{after.trim()}</p>}
      <p style={sentence}>{score}</p>
      <p style={sentence}>{subject}</p>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "16px", marginTop: "28px" }}>
        <span style={{ minWidth: 0, fontSize: "18px", fontWeight: 500 }}>
          {theme.showBranding && t("game:recap.sticker.attribution")}
        </span>
        {brand}
      </div>
    </div>
  )
}

export default TrophySticker
