import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { InlineNotice } from "./InlineNotice"

it('InlineNotice: Fehler hat role="alert", sonst role="status"', () => {
  const error = renderToStaticMarkup(<InlineNotice tone="error">Kaputt</InlineNotice>)
  expect(error).toContain('role="alert"')
  expect(error).not.toContain('role="status"')

  for (const tone of ["info", "ok"] as const) {
    const html = renderToStaticMarkup(<InlineNotice tone={tone}>Hinweis</InlineNotice>)
    expect(html, tone).toContain('role="status"')
    expect(html, tone).not.toContain('role="alert"')
  }
})
