import AnimatedErrorPage from "@razzoozle/web/components/AnimatedErrorPage"
import { useNavigate } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"

const NotFound = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()

  return (
    <AnimatedErrorPage
      variant="notFound"
      title={t(["errors:notFound.title", "common:networkError"])}
      description={t(["errors:notFound.description", "common:bootFailure"])}
      onBack={() => navigate({ to: "/" })}
    />
  )
}

export default NotFound
