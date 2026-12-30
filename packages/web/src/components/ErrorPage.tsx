import AnimatedErrorPage from "@razzoozle/web/components/AnimatedErrorPage"
import Button from "@razzoozle/web/components/Button"
import { publicNoticeText } from "@razzoozle/web/features/game/phone/notices"
import { useScene } from "@razzoozle/web/features/theme/scene"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { lazy, Suspense, type ComponentType } from "react"
import { useTranslation } from "react-i18next"

export type ErrorVariant = "notFound" | "client" | "server" | "generic"

export function errorBackPath(pathname: string) {
  if (/^\/manager(?:\/|$)|^\/theme-preview\/?$/.test(pathname)) return "/manager"
  if (/^\/(?:party\/manager|display|satellite)(?:\/|$)/.test(pathname)) return "/"
}

type PublicErrorNoticeProps = { id: "notFound" | "crash"; onAction: () => void }

function InlineErrorNotice({ id, onAction }: PublicErrorNoticeProps) {
  const { t, i18n } = useTranslation()
  const copy = `common:phone.notices.${id}` as const
  const text = publicNoticeText[id]
  return (
    <div role={id === "crash" ? "alert" : "status"} className="flex flex-1 flex-col gap-4 overflow-y-auto bg-brand-primary px-5 py-6 text-primary-contrast-text md:*:max-w-sm">
      <h1 className="mt-auto text-4xl font-extrabold">{t(`${copy}.lead`, { defaultValue: text.lead })}{i18n.language.startsWith("zh") ? "" : " "}{t(`${copy}.word`, { defaultValue: text.word })}</h1>
      <p className="text-xl">{t(`${copy}.description`, { defaultValue: text.description })}</p>
      <Button type="button" size="lg" variant="stage" className="mb-auto" onClick={onAction}>
        {t(id === "crash" ? "common:phone.notices.actions.reload" : "common:phone.notices.actions.pin", { defaultValue: text.action })}
      </Button>
    </div>
  )
}

// A failed route import can coincide with the notice chunk being unavailable.
const LazyPhoneNotice = lazy<ComponentType<PublicErrorNoticeProps>>(() =>
  import("@razzoozle/web/features/game/phone/PhoneNotice")
    .then(({ PhoneNotice }) => ({ default: PhoneNotice }))
    .catch(() => ({ default: InlineErrorNotice })),
)

export function PublicErrorNotice(props: PublicErrorNoticeProps) {
  useScene("work", "phone")
  return (
    <div className="flex h-dvh flex-col">
      <Suspense fallback={<InlineErrorNotice {...props} />}>
        <LazyPhoneNotice {...props} />
      </Suspense>
    </div>
  )
}

// Best-effort extraction of an HTTP status code from a thrown error. Router /
// fetch errors carry the code under varying property names; we probe the common
// ones before giving up.
const extractStatus = (error: unknown): number | undefined => {
  if (typeof error !== "object" || error === null) return undefined
  const candidate = error as Record<string, unknown>
  for (const key of ["status", "statusCode", "httpStatus", "code"]) {
    const value = candidate[key]
    if (typeof value === "number" && Number.isFinite(value)) return value
    if (typeof value === "string") {
      const parsed = Number.parseInt(value, 10)
      if (Number.isFinite(parsed)) return parsed
    }
  }
  return undefined
}

// 4xx → client (the request was off), 5xx → server (we broke), else generic.
const variantFromError = (error: unknown): ErrorVariant => {
  const status = extractStatus(error)
  if (status === undefined) return "generic"
  if (status >= 400 && status < 500) return "client"
  if (status >= 500 && status < 600) return "server"
  return "generic"
}

const ErrorPage = ({ error }: { error: Error }) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const pathname = useRouterState({ select: ({ location }) => location.pathname })
  const backTo = errorBackPath(pathname)

  if (!backTo) {
    const missing = extractStatus(error) === 404
    return (
      <PublicErrorNotice
        id={missing ? "notFound" : "crash"}
        onAction={missing ? () => navigate({ to: "/" }) : () => window.location.reload()}
      />
    )
  }

  return (
    <AnimatedErrorPage
      variant={variantFromError(error)}
      title={t(["errors:route.title", "common:networkError"])}
      description={t(["errors:route.description", "common:bootFailure"])}
      detail={error.message || undefined}
      backTo={backTo}
      onBack={/^\/manager\/?$/.test(pathname)
        ? () => { void navigate({ to: backTo, reloadDocument: true }) }
        : undefined}
    />
  )
}

export default ErrorPage
