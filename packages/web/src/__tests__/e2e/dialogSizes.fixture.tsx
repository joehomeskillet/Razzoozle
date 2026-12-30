// Mounted by dialogSizes.spec.ts: one real dialog, chosen by the query string.
import "@fontsource-variable/rubik/wght.css"
import "@razzoozle/web/index.css"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import DialogPanel, { type DialogSize } from "@razzoozle/web/components/manager/DialogPanel"
import AssignmentShareDialog from "@razzoozle/web/features/manager/components/configurations/assignments/AssignmentShareDialog"
import common from "@razzoozle/web/locales/de/common.json"
import manager from "@razzoozle/web/locales/de/manager.json"
import { createInstance } from "i18next"
import { useState } from "react"
import { createRoot } from "react-dom/client"
import { I18nextProvider } from "react-i18next"
import examples from "../../../../common/src/contracts/assignment-examples.json"

const query = new URLSearchParams(window.location.search)
const kind = query.get("kind")
const size = (query.get("size") ?? undefined) as DialogSize | undefined
const maxWidth = (query.get("maxWidth") ?? undefined) as "md" | "lg" | undefined
const close = () => {}

const Dialog = () => {
  const [open, setOpen] = useState(false)
  const opener = <button id="probe-trigger" type="button" onClick={() => setOpen(true)}>Öffnen</button>
  const long = <span data-testid="middle" className="block h-375">Inhalt</span>

  if (kind === "alert") {
    return (
      <AlertDialog
        trigger={<button type="button">Öffnen</button>}
        size={size}
        title="Titel"
        description={long}
        confirmLabel="Löschen"
        onConfirm={close}
      />
    )
  }
  if (kind === "share") {
    return (
      <>
        {opener}
        <AssignmentShareDialog
          assignment={{ ...examples.create.success[0].body, state: "open", deadline: null }}
          open={open}
          onOpenChange={setOpen}
        />
      </>
    )
  }
  return (
    <>
      {opener}
      <DialogPanel
        open={open}
        onOpenChange={setOpen}
        titleId="probe-title"
        contentId="probe"
        title="Titel"
        size={size}
        maxWidth={maxWidth}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>Abbrechen</Button>
            <Button>Übernehmen und speichern</Button>
          </>
        }
      >
        <input aria-label="Name" />
        {long}
      </DialogPanel>
    </>
  )
}

const i18n = createInstance()
await i18n.init({ lng: "de", ns: ["common", "manager"], resources: { de: { common, manager } } })
createRoot(document.getElementById("root")!).render(<I18nextProvider i18n={i18n}><Dialog /></I18nextProvider>)
