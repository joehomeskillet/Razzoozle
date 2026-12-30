import { RichText } from "@razzoozle/web/components/RichText"
import { Fragment } from "react"

export type SolutionPair = readonly [label: string, answer: string]

/** For a complete set of gaps, place the solutions back in the sentence. */
export function PairList({ pairs, segments }: { pairs: readonly SolutionPair[]; segments?: readonly string[] }) {
  if (segments?.length === pairs.length + 1) {
    return (
      <p className="phone-text wrap-anywhere whitespace-pre-wrap">
        {pairs.map(([, answer], i) => (
          <Fragment key={i}>
            <RichText text={segments[i]} />
            <strong className="border-b-2 border-current"><RichText text={answer} /></strong>
          </Fragment>
        ))}
        <RichText text={segments[pairs.length]} />
      </p>
    )
  }
  return (
    <dl className="divide-y divide-current wrap-anywhere">
      {pairs.map(([label, answer], index) => (
        <div key={index} className="grid grid-cols-2 gap-3 py-2">
          <dt className="phone-text"><RichText text={label} /></dt>
          <dd className="phone-row"><RichText text={answer} /></dd>
        </div>
      ))}
    </dl>
  )
}
