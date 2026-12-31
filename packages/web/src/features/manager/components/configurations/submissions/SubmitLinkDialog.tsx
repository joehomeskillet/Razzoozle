import Button from "@razzoozle/web/components/Button"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import QRCode from "@razzoozle/web/components/QRCode"
import { Link } from "lucide-react"
import { useId, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

export function SubmitLinkDialog({ token }: { token?: string }) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(false)
  if (!token) return <p className="text-sm text-ink-subtle">{t("manager:submissions.submitLinkUnavailable")}</p>

  // The browser sends neither the fragment nor its token in requests.
  const url = new URL("/submit", window.location.origin)
  url.hash = new URLSearchParams({ token }).toString()
  const link = url.href
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      toast.success(t("common:copied"))
    } catch {
      toast.error(t("manager:result.share.copyFailed"))
    }
  }

  return (
    <>
      <Button id={id + "-trigger"} type="button" variant="secondary" className="rounded-sm text-sm max-sm:px-3" onClick={() => setOpen(true)}>
        <Link aria-hidden />
        {t("manager:submissions.submitLink")}
      </Button>
      <DialogPanel open={open} onOpenChange={setOpen} titleId={id + "-title"} contentId={id}
        title={t("manager:submissions.submitLink")} size="l"
        footer={<Button type="button" onClick={() => void copy()}>{t("manager:submissions.copyLink")}</Button>}>
        <div className="flex flex-col items-center gap-3 py-3">
          <QRCode value={link} size={360} />
          <a href={link} className="break-all text-center text-brand-primary underline">{link}</a>
        </div>
      </DialogPanel>
    </>
  )
}
