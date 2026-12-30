// Mounted by dialogSizes.spec.ts: one real dialog, chosen by the query string.
import "@fontsource-variable/rubik/wght.css"
import "@razzoozle/web/index.css"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import DialogPanel, { type DialogSize } from "@razzoozle/web/components/manager/DialogPanel"
import AssignmentShareDialog from "@razzoozle/web/features/manager/components/configurations/assignments/AssignmentShareDialog"
import TemplateSaveDialog from "@razzoozle/web/features/manager/components/templates/TemplateSaveDialog"
import common from "@razzoozle/web/locales/de/common.json"
import manager from "@razzoozle/web/locales/de/manager.json"
import { createInstance } from "i18next"
import { LoaderCircle } from "lucide-react"
import { useState } from "react"
import { createRoot } from "react-dom/client"
import { I18nextProvider } from "react-i18next"
import examples from "../../../../common/src/contracts/assignment-examples.json"

const query = new URLSearchParams(window.location.search)
const kind = query.get("kind")
const size = (query.get("size") ?? undefined) as DialogSize | undefined
const maxWidth = (query.get("maxWidth") ?? undefined) as "md" | "lg" | undefined
/** Buttons of a real dialog, the main one last. */
const labels = JSON.parse(query.get("labels") ?? '["Abbrechen","Übernehmen"]') as string[]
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
  if (kind === "save") {
    return (
      <>
        <button id="template-save-dialog-trigger" type="button" onClick={() => setOpen(true)}>Öffnen</button>
        <TemplateSaveDialog open={open} onOpenChange={setOpen} name="Alpen" questions={[]} />
      </>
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
            {labels.slice(0, -1).map((label) => (
              <Button key={label} variant="secondary" onClick={() => setOpen(false)}>{label}</Button>
            ))}
            <Button>
              {query.has("busy") && <LoaderCircle aria-hidden />}
              {labels.at(-1)}
            </Button>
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
