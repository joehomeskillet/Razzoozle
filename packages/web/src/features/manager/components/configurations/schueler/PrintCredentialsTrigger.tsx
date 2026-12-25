import { useState } from "react"
import { Printer } from "lucide-react"
import { useTranslation } from "react-i18next"
import Button from "@razzoozle/web/components/Button"
import PrintCredentialsDialog from "./PrintCredentialsDialog"
import type { SchuelerStudent, StudentClassRef } from "./useSchuelerManager"

interface PrintCredentialsTriggerProps {
  students: SchuelerStudent[]
  classes: StudentClassRef[]
  selectedIds?: Set<number>
}

/**
 * PrintCredentialsTrigger — standalone toolbar button + dialog for credential printing.
 * Use in ConfigSchueler ActionFooter after F2 merge.
 *
 * Example (in ConfigSchueler):
 * <PrintCredentialsTrigger students={allStudents} classes={classes} />
 */
const PrintCredentialsTrigger = ({ students, classes, selectedIds }: PrintCredentialsTriggerProps) => {
  const { t } = useTranslation()
  const [isPrintDialogOpen, setIsPrintDialogOpen] = useState(false)

  return (
    <>
      <Button
        variant="secondary"
        size="md"
        className="rounded-[var(--radius-theme)]"
        onClick={() => setIsPrintDialogOpen(true)}
        data-testid="print-credentials-button"
      >
        <Printer className="size-5" aria-hidden strokeWidth={2.5} />
        <span>{t("manager:schueler.printCredentials")}</span>
      </Button>

      <PrintCredentialsDialog
        open={isPrintDialogOpen}
        onOpenChange={setIsPrintDialogOpen}
        students={students}
        classes={classes}
        selectedIds={selectedIds}
      />
    </>
  )
}

export default PrintCredentialsTrigger
