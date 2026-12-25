import { useThemeStore } from "@razzoozle/web/features/theme/store"
import clsx from "clsx"
import type QRCodeStyling from "qr-code-styling"
import type { Options } from "qr-code-styling"
import { useEffect, useMemo, useRef } from "react"

interface Props {
  value: string
  size: number
  className?: string
}

/**
 * Themed, on-brand QR code (qr-code-styling). Players SCAN this to join, so
 * scannability beats flair: dark-purple rounded dots on a solid white
 * background give strong contrast, error-correction level "M", no center logo.
 *
 * The QRCodeStyling instance is created once (per mount), appended to a
 * container div, then `.update()`d whenever the value, size, or theme colors
 * change — matching the imperative lifecycle the library expects.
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

  useEffect(() => {
    const container = ref.current
    if (!container) return

    let mounted = true
    void import("qr-code-styling").then(({ default: Renderer }) => {
      if (!mounted) return
      const instance = new Renderer(latestOptions.current)
      qr.current = instance
      instance.append(container)
    }).catch(() => {
      // The join code or link remains available if the QR renderer fails to load.
    })
    return () => {
      mounted = false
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
      ref={ref}
      className={clsx("[&>svg]:block [&>svg]:h-auto [&>svg]:w-full", className)}
      // `size` is the upper bound: narrow containers scale the code down.
      style={{ width: size, maxWidth: "100%", height: "auto", aspectRatio: 1 }}
    />
  )
}

export default QRCode
