// Stands in for components/Markdown.tsx, which sets formulas itself from release 10.3
// on. The rest of the stage is the real one.
import { RichText } from "../../../components/RichText"

const FormulaMarkdown = ({ children, className }: { children: string, className?: string }) => (
  <span className={className}><RichText text={children} /></span>
)

export default FormulaMarkdown
