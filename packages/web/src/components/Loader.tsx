import { useTranslation } from "react-i18next"
import { twMerge } from "@razzoozle/web/utils/twMerge"

interface Props {
  className?: string
}

const Loader = ({ className }: Props) => {
  const { t } = useTranslation()
  return (
    <svg
      role="status"
      aria-label={t("common:loading")}
      xmlns="http://www.w3.org/2000/svg"
      className={twMerge("animate-loader text-current", className)}
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid"
    >
      <circle
        cx="50"
        cy="50"
        r="34"
        stroke="currentColor"
        strokeWidth="13"
        strokeLinecap="round"
        fill="none"
        strokeDasharray="107 107"
      />
    </svg>
  )
}

export default Loader
