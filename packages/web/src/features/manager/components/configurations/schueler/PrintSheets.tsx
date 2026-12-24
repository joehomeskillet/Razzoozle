import { useEffect, useRef } from "react"
import QRCode from "qr-code-styling"
import { useTranslation } from "react-i18next"
import { splitGraphemes } from "@razzoozle/web/utils/splitGraphemes"
import type { PinView, SchuelerStudent } from "./useSchuelerManager"

interface PrintSheetsProps {
  students: Pick<SchuelerStudent, "id" | "displayName">[]
  pins: ReadonlyMap<number, Pick<PinView, "pin" | "symbols">>
  className: string
  loginUrl: string
}

const PrintSheets = ({ students, pins, className, loginUrl }: PrintSheetsProps) => {
  const { t } = useTranslation()

  return (
    <div className="print-only" style={{ display: "none" }}>
      {students.map((student) => {
        const pinView = pins.get(student.id)
        const symbols = pinView?.symbols?.length === 4 ? pinView.symbols : splitGraphemes(pinView?.pin ?? "")

        return (
          <div
            key={student.id}
            className="print-sheet w-full text-(--ink)"
            style={{
              breakAfter: "page",
              pageBreakAfter: "always",
              width: "210mm",
              height: "297mm",
              padding: "20mm",
              boxSizing: "border-box",
              display: "flex",
              flexDirection: "column",
              gap: "16px",
              fontFamily: "sans-serif",
            }}
          >
            {/* Header */}
            <div>
              <h1 style={{ fontSize: "24px", fontWeight: 700, margin: 0 }}>
                {student.displayName}
              </h1>
              <p className="text-(--ink-medium)" style={{ fontSize: "14px", margin: "4px 0 0 0" }}>
                {className}
              </p>
            </div>

            {/* PIN Section */}
            {symbols.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div>
                  <p className="text-(--ink-medium)" style={{ fontSize: "12px", fontWeight: 600, margin: "0 0 8px 0" }}>
                    {t("manager:schueler.printLoginHint")}
                  </p>
                  <div
                    style={{
                      fontSize: "32px",
                      fontFamily: "monospace",
                      fontWeight: 700,
                      letterSpacing: "8px",
                      display: "flex",
                      gap: "4px",
                    }}
                  >
                    {symbols.map((emoji, i) => (
                      <span key={i} style={{ width: "48px", textAlign: "center" }}>
                        {emoji}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Confidentiality Notice */}
                <p className="text-(--ink-medium)" style={{ fontSize: "10px", fontStyle: "italic", margin: 0 }}>
                  {t("manager:schueler.printConfidentialNote")}
                </p>
              </div>
            )}

            {/* QR Code */}
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                alignItems: "center",
                minHeight: "120px",
              }}
            >
              <QRCodeCanvas url={loginUrl} />
            </div>

            {/* Login URL */}
            <div className="border-t border-(--line)" style={{ paddingTop: "12px" }}>
              <p className="text-(--ink-medium)" style={{ fontSize: "10px", margin: 0, wordBreak: "break-all" }}>
                {loginUrl}
              </p>
            </div>
          </div>
        )
      })}
    </div>
  )
}

interface QRCodeCanvasProps {
  url: string
}

const QRCodeCanvas = ({ url }: QRCodeCanvasProps) => {
  const canvasRef = useRef<HTMLDivElement>(null)
  const { t } = useTranslation()
  const qrError = t("manager:schueler.printQrError")

  useEffect(() => {
    if (!canvasRef.current || !url) return

    try {
      const qr = new QRCode({
        width: 200,
        height: 200,
        type: "canvas",
        margin: 0,
        data: url,
      })

      canvasRef.current.replaceChildren()
      qr.append(canvasRef.current)
    } catch (err) {
      console.error("QR Code generation failed:", err)
      canvasRef.current.textContent = qrError
    }
  }, [url, qrError])

  return (
    <div
      ref={canvasRef}
      style={{ width: "200px", height: "200px" }}
      aria-label={t("manager:schueler.printQrAria", { url })}
      role="img"
    />
  )
}

export default PrintSheets
