import { RankedAnswerList } from "./RankedAnswerList"

interface Props {
  textResponses: Record<string, number> | undefined
  stage?: boolean
}

const BrainstormDisplay = ({ textResponses, stage }: Props) => (
  <div className={stage ? "flex min-h-0 w-full flex-1 flex-col" : "flex w-full max-w-7xl flex-col px-4 lg:min-h-0 lg:max-w-[85vw]"}>
    <RankedAnswerList textResponses={textResponses} stage={stage} />
  </div>
)

export default BrainstormDisplay
