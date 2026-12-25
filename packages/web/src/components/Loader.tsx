import { twMerge } from "tailwind-merge"

interface Props {
  className?: string
}

const Loader = ({ className }: Props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className={twMerge("animate-spin text-current", className)}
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
      strokeDasharray="107 107"
      fill="none"
    />
  </svg>
)

export default Loader
