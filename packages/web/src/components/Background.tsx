import defaultLogo from "@razzoozle/web/assets/logo.svg"
import GithubIcon from "@razzoozle/web/components/GithubIcon"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { type PropsWithChildren } from "react"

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
  const appTitle = theme.appTitle?.trim()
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
        scrollable ? "touch-pan-y overflow-x-hidden overflow-y-auto px-4 py-6 *:shrink-0" : "overflow-hidden"
      } ${
        align === "top" ? "pt-8" : "before:mt-auto after:mb-auto"
      }`}
      style={isCream ? { color: "var(--color-field-ink)" } : undefined}
    >
      {/* Brand above the login: a custom uploaded logo wins; otherwise show the
          themed appTitle as text; fall back to the bundled logo only when
          neither is set. */}
      {theme.logo ? (
        <>
          <div className="relative z-10 mb-10 flex items-center justify-center">
            <span aria-hidden className="brand-halo h-36 w-36 md:h-44 md:w-44" />
            <img
              src={theme.logo}
              className="relative z-10 h-24 md:h-28"
              alt={appTitle ?? "logo"}
            />
          </div>
          <h1 className="sr-only">{appTitle ?? "Razzoozle"}</h1>
        </>
      ) : appTitle ? (
        <h1
          className={`z-10 mb-10 max-w-full text-center text-3xl font-extrabold tracking-tight wrap-anywhere hyphens-auto sm:text-4xl md:text-5xl ${
            isCream ? "text-[color:var(--color-field-ink)]" : "text-white drop-shadow-lg"
          }`}
        >
          {appTitle}
        </h1>
      ) : (
        <>
          <div className="relative z-10 mb-10 flex items-center justify-center">
            <span aria-hidden className="brand-halo h-36 w-36 md:h-44 md:w-44" />
            <img
              src={defaultLogo}
              className="relative z-10 h-24 md:h-28"
              alt="logo"
            />
          </div>
          <h1 className="sr-only">{appTitle ?? "Razzoozle"}</h1>
        </>
      )}
      {children}

      {theme.showBranding && (
        <a
          href="https://github.com/joehomeskillet/Razzoozle"
          target="_blank"
          rel="noopener noreferrer"
          className={`z-10 flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary transition hover:brightness-125 ${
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
