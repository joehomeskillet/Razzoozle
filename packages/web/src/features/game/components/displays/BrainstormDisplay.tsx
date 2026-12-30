import { RankedAnswerList } from "./RankedAnswerList"

interface Props {
  textResponses: Record<string, number> | undefined
}

const BrainstormDisplay = ({ textResponses }: Props) => (
  <div className="flex w-full max-w-7xl flex-col px-4 lg:min-h-0 lg:max-w-[85vw]">
    <RankedAnswerList textResponses={textResponses} />
  </div>
)

export default BrainstormDisplay
