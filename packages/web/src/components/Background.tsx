import { getCustomAppTitle, getCustomLogo, type Theme } from "@razzoozle/common/types/theme"
import logoMark from "@razzoozle/web/assets/logo-mark.svg"
import wordmark from "@razzoozle/web/assets/logo.svg?raw"
import GithubIcon from "@razzoozle/web/components/GithubIcon"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { type PropsWithChildren, useState } from "react"

// The same precedence applies in the console, the entry form and the lobby.
// Only the bundled wordmark is inline. Uploaded files stay isolated in <img>.
export const Brand = ({ theme, compact = false }: {
  theme: Pick<Theme, "logo" | "appTitle">
  compact?: boolean
}) => {
  const logo = getCustomLogo(theme.logo)
  const title = getCustomAppTitle(theme.appTitle)
  const [failed, setFailed] = useState<string>()
  if (logo && failed !== logo) {
    return (
      <img
        src={logo}
        alt={title || "Razzoozle"}
        className={compact ? "h-7 min-w-0 max-w-full object-contain" : "max-h-full max-w-full object-contain"}
        onError={() => setFailed(logo)}
      />
    )
  }
  if (title || logo) return <span className="truncate">{title || "Razzoozle"}</span>
  if (compact) return <img src={logoMark} alt="Razzoozle" className="h-7 w-auto" />
  return <span className="brand-word" dangerouslySetInnerHTML={{ __html: wordmark }} />
}

// `plain` is kept for API compatibility but no longer changes the visuals: the
// page background is now painted exclusively by the single cream gradient on
// <body>. Background never paints a full-bleed page background of its own —
// neither the themed photo wallpaper, the brand gradient, nor the dark scrim —
// so the one body bg shows through consistently on every screen.
const Background = ({
  children,
  field = "ink",
  align = "center",
  scrollable = false,
}: PropsWithChildren<{
  plain?: boolean
  field?: "cream" | "ink"
  align?: "center" | "top"
  scrollable?: boolean
}>) => {
  const { theme } = useThemeStore()
  const isCream = field === "cream"

  return (
    // h-dvh keeps scrolling inside this root or its children because the
    // body uses touch-none. Auto margins centre content when there is room and
    // keep the top reachable when it overflows.
    // align="top" pages (/trophies, /r/:id) supply their own scroll container
    // as a direct flex child after the logo (min-h-0 flex-1 overflow-y-auto).
    // It ends above the version link, so the link never covers content.
    <section
      className={`relative flex h-dvh flex-col items-center ${
        scrollable ? "touch-pan-y touch-pinch-zoom overflow-x-hidden overflow-y-auto px-4 py-6 *:shrink-0" : "overflow-hidden"
      } ${
        align === "top" ? "pt-8" : "before:mt-auto after:mb-auto"
      }`}
      style={isCream ? { color: "var(--color-field-ink)" } : undefined}
    >
      <h1 className="z-10 mb-10 flex min-h-24 w-4/5 max-w-md items-center justify-center text-center text-3xl font-extrabold tracking-tight text-field-ink wrap-anywhere hyphens-auto *:whitespace-normal sm:text-4xl md:min-h-28 md:text-5xl">
        <Brand theme={theme} />
      </h1>
      {children}

      {theme.showBranding && (
        <a
          href="https://github.com/joehomeskillet/Razzoozle"
          target="_blank"
          rel="noopener noreferrer"
          className={`text-primary-readable z-10 flex min-h-11 items-center gap-1.5 text-sm font-semibold underline-offset-4 hover:underline ${
            scrollable
              ? "mt-4"
              : align === "top"
                ? "shrink-0"
                : "absolute bottom-1 left-1/2 -translate-x-1/2"
          }`}
        >
          <GithubIcon size={14} />
          {/* oxlint-disable-next-line no-undef */}
          Razzoozle - v{__APP_VERSION__}
        </a>
      )}
    </section>
  )
}

export default Background
