import { useThemeStore } from "@razzoozle/web/features/theme/store"
import clsx from "clsx"
import type QRCodeStyling from "qr-code-styling"
import type { Options } from "qr-code-styling"
import rendererUrl from "qr-code-styling/lib/qr-code-styling.js?url"
import { useEffect, useMemo, useRef, useState } from "react"

interface Props {
  value: string
  size: number
  className?: string
}

const RETRY_MS = 5_000
const HANGING_MS = 10_000

/**
 * The library is a classic script that sets a global. Unlike a failed import(),
 * which the browser keeps until the page reloads, a script can be requested again.
 * The query keeps a new attempt from joining a request that hangs.
 */
const loadRenderer = (attempt: number) =>
  new Promise<typeof QRCodeStyling>((resolve, reject) => {
    const renderer = () =>
      (window as { QRCodeStyling?: typeof QRCodeStyling }).QRCodeStyling
    const loaded = renderer()
    if (loaded) {
      resolve(loaded)
      return
    }
    const script = document.createElement("script")
    script.src = attempt > 1 ? `${rendererUrl}?attempt=${attempt}` : rendererUrl
    const settle = () => {
      script.remove()
      const Renderer = renderer()
      if (Renderer) resolve(Renderer)
      else reject(new Error("QR renderer unavailable"))
    }
    script.onload = settle
    script.onerror = settle
    document.head.append(script)
  })

/**
 * Themed, on-brand QR code (qr-code-styling). Players SCAN this to join, so
 * scannability beats flair: dark-purple rounded dots on a solid white
 * background give strong contrast, error-correction level "M", no center logo.
 *
 * The QRCodeStyling instance is created once (per mount), appended to a
 * container div, then `.update()`d whenever the value, size, or theme colors
 * change — matching the imperative lifecycle the library expects.
 *
 * Until the code has been drawn, the value is shown as text.
 */
const QRCode = ({ value, size, className }: Props) => {
  const { theme } = useThemeStore()
  const ref = useRef<HTMLDivElement>(null)

  const options = useMemo<Options>(
    () => ({
      type: "svg",
      width: size,
      height: size,
      data: value,
      margin: 4,
      qrOptions: { errorCorrectionLevel: "M" },
      dotsOptions: { type: "rounded", color: theme.colorSecondary },
      backgroundOptions: { color: "#ffffff" },
      cornersSquareOptions: {
        type: "extra-rounded",
        color: theme.colorPrimary,
      },
      cornersDotOptions: { color: theme.colorSecondary },
    }),
    [value, size, theme.colorSecondary, theme.colorPrimary],
  )

  const qr = useRef<QRCodeStyling | null>(null)
  const latestOptions = useRef(options)
  const [drawn, setDrawn] = useState(false)

  useEffect(() => {
    const container = ref.current
    if (!container) return

    let mounted = true
    let attempts = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    const load = async () => {
      if (qr.current) return
      attempts += 1
      clearTimeout(retry)
      retry = setTimeout(load, HANGING_MS)
      try {
        const Renderer = await loadRenderer(attempts)
        if (!mounted || qr.current) return
        const instance = new Renderer(latestOptions.current)
        instance.append(container)
        qr.current = instance
        clearTimeout(retry)
        setDrawn(true)
      } catch {
        if (!mounted || qr.current) return
        clearTimeout(retry)
        retry = setTimeout(load, RETRY_MS)
      }
    }
    void load()
    window.addEventListener("online", load)
    return () => {
      mounted = false
      clearTimeout(retry)
      window.removeEventListener("online", load)
      qr.current = null
      container.replaceChildren()
    }
  }, [])

  useEffect(() => {
    latestOptions.current = options
    qr.current?.update(options)
  }, [options])

  return (
    <div
      className={clsx("relative", className)}
      // `size` is the upper bound: narrow containers scale the code down.
      style={{ width: size, maxWidth: "100%", height: "auto", aspectRatio: 1 }}
    >
      <div ref={ref} className="[&>svg]:block [&>svg]:h-auto [&>svg]:w-full" />
      {!drawn && (
        <p className="absolute inset-0 flex items-center justify-center text-center text-sm font-bold break-all text-field-ink">
          {value}
        </p>
      )}
    </div>
  )
}

export default QRCode
