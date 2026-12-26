import Button from "@razzoozle/web/components/Button"
import type { TFunction } from "i18next"
import { CheckCircle2 } from "lucide-react"
import { motion } from "motion/react"
import { useEffect, useRef } from "react"

interface SubmitSuccessCardProps {
  reducedMotion: boolean | null
  t: TFunction
  handleReset: () => void
}

const SubmitSuccessCard = ({
  reducedMotion,
  t,
  handleReset,
}: SubmitSuccessCardProps) => {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: 12 }}
      animate={reducedMotion ? undefined : { opacity: 1, scale: 1, y: 0 }}
      transition={
        reducedMotion ? undefined : { duration: 0.28, ease: "easeOut" }
      }
      className="relative z-10 mx-auto flex w-full max-w-md flex-col items-center gap-4 rounded-theme border border-hairline bg-surface p-6 text-center shadow-flat"
    >
      <motion.div
        initial={reducedMotion ? false : { opacity: 0, scale: 0.7 }}
        animate={reducedMotion ? undefined : { opacity: 1, scale: 1 }}
        transition={
          reducedMotion
            ? undefined
            : { duration: 0.28, ease: "easeOut", delay: 0.08 }
        }
        className="flex size-16 items-center justify-center rounded-full bg-status-online-bg text-status-online-text"
      >
        <CheckCircle2 className="size-10" />
      </motion.div>
      <h2 ref={heading} tabIndex={-1} className="text-2xl font-bold text-field-ink outline-none">
        {t("submit:success.title")}
      </h2>
      <p className="text-sm leading-6 text-field-ink/70">
        {t("submit:success.body")}
      </p>
      <Button onClick={handleReset} className="w-full">
        {t("submit:success.again")}
      </Button>
    </motion.div>
  )
}

export default SubmitSuccessCard
