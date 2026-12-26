import { extendTailwindMerge } from "tailwind-merge"

export const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      radius: ["theme"],
      text: ["stage-title", "stage-value", "stage-label"],
      shadow: ["flat"],
    },
  },
})
