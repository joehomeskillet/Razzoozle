import { RichText } from "@razzoozle/web/components/RichText"

export function OrderList({ items }: { items: readonly string[] }) {
  return (
    <ol className="phone-row list-decimal divide-y divide-current ps-8 wrap-anywhere">
      {items.map((text, index) => (
        <li key={index} className="py-2 ps-2"><RichText text={text} /></li>
      ))}
    </ol>
  )
}
