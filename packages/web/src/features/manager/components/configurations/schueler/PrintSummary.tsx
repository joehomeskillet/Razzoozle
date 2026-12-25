import { useTranslation } from "react-i18next"
import type { PinView, SchuelerStudent } from "./useSchuelerManager"

interface PrintSummaryProps {
  students: Pick<SchuelerStudent, "id" | "displayName" | "active">[]
  pins: ReadonlyMap<number, Pick<PinView, "pin" | "symbols">>
  className: string
}

const PrintSummary = ({ students, pins, className }: PrintSummaryProps) => {
  const { t } = useTranslation()
  return (
    <div
      className="print-summary print-only text-(--ink)"
      style={{
        display: "none",
        width: "210mm",
        height: "297mm",
        padding: "20mm",
        boxSizing: "border-box",
        fontFamily: "sans-serif",
      }}
    >
      {/* Header */}
      <div style={{ marginBottom: "24px" }}>
        <h1 style={{ fontSize: "24px", fontWeight: 700, margin: 0 }}>
          {t("manager:schueler.printSummaryTitle")}
        </h1>
        <p className="text-(--ink-medium)" style={{ fontSize: "14px", margin: "4px 0 0 0" }}>
          {className}
        </p>
      </div>

      {/* Table */}
      <table
        style={{
          width: "100%",
          borderCollapse: "collapse",
          fontSize: "12px",
        }}
      >
        <thead>
          <tr className="border-b-2 border-(--ink)">
            <th
              style={{
                textAlign: "left",
                padding: "8px",
                fontWeight: 600,
              }}
            >
              {t("manager:schueler.printName")}
            </th>
            <th
              style={{
                textAlign: "center",
                padding: "8px",
                fontWeight: 600,
              }}
            >
              {t("manager:schueler.pinTitle")}
            </th>
            <th
              style={{
                textAlign: "center",
                padding: "8px",
                fontWeight: 600,
              }}
            >
              {t("manager:schueler.printStatus")}
            </th>
          </tr>
        </thead>
        <tbody>
          {students.map((student) => {
            const pinView = pins.get(student.id)
            const displayPin = pinView?.symbols?.join("") || pinView?.pin || "—"

            return (
              <tr
                key={student.id}
                className="border-b border-(--line) even:bg-(--surface-2)"
              >
                <td style={{ padding: "8px" }}>{student.displayName}</td>
                <td
                  style={{
                    textAlign: "center",
                    padding: "8px",
                    fontFamily: "monospace",
                    fontWeight: 600,
                  }}
                >
                  {displayPin}
                </td>
                <td style={{ textAlign: "center", padding: "8px" }}>
                  {student.active === false ? t("manager:schueler.statusInactive") : t("manager:schueler.statusActive")}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>

      {/* Footer Note */}
      <div className="text-(--ink-medium)" style={{ marginTop: "24px", fontSize: "10px" }}>
        <p style={{ margin: 0 }}>
          {t("manager:schueler.printConfidentialNote")}
        </p>
      </div>
    </div>
  )
}

export default PrintSummary
