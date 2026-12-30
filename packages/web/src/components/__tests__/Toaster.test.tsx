import type { ReactElement, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

const captured = vi.hoisted(() => ({
  toasterProps: null as null | Record<string, unknown>,
  toastBarProps: null as null | Record<string, unknown>,
}))

vi.mock("react-hot-toast", () => {
  const toast = Object.assign(vi.fn(), {
    remove: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  })
  const Toaster = (props: Record<string, unknown> & { children?: (t: unknown) => ReactElement }) => {
    captured.toasterProps = props
    const sampleToast = {
      id: "t1",
      type: "success",
      visible: true,
      dismissed: false,
      pauseDuration: 0,
      createdAt: 0,
      message: "Gespeichert",
      ariaProps: { role: "status", "aria-live": "polite" },
    }
    return props.children ? props.children(sampleToast) : null
  }
  const ToastBar = (props: Record<string, unknown> & { children?: (c: { icon: ReactNode; message: ReactNode }) => ReactNode }) => {
    captured.toastBarProps = props
    return props.children ? props.children({ icon: null, message: "Gespeichert" }) : null
  }
  return { default: toast, Toaster, ToastBar }
})

import Toaster, { toastPlacement } from "../Toaster"

afterEach(() => {
  captured.toasterProps = null
  captured.toastBarProps = null
})

describe("Toaster placement", () => {
  it.each([
    "/manager/config",
    "/manager/config/quiz",
    "/manager/quizz",
    "/manager/quizz/x",
    "/manager/template/x",
  ])("places %s at the bottom of the console above the action bar", (pathname) => {
    const placement = toastPlacement(pathname)
    expect(placement).toBe("console")

    renderToStaticMarkup(<Toaster placement={placement} />)
    expect(captured.toasterProps?.position).toBe("bottom-center")
    expect(captured.toasterProps?.containerStyle).toEqual({
      bottom: "calc(env(safe-area-inset-bottom, 0px) + 85px)",
    })
    expect((captured.toastBarProps?.style as Record<string, unknown>)?.pointerEvents).toBe("none")
  })

  it.each([
    "/",
    "/manager",
    "/manager/",
    "/party/manager/x",
    "/party/x",
    "/display",
    "/display/play",
    "/satellite/x",
    "/quizz/x/solo",
    "/submit",
  ])("keeps %s at the top with the existing containerStyle", (pathname) => {
    const placement = toastPlacement(pathname)
    expect(placement).toBe("top")

    renderToStaticMarkup(<Toaster placement={placement} />)
    expect(captured.toasterProps?.position).toBe("top-center")
    expect(captured.toasterProps?.containerStyle).toEqual({
      top: "calc(env(safe-area-inset-top, 0px) + 16px)",
    })
    expect((captured.toastBarProps?.style as Record<string, unknown>)?.pointerEvents).toBeUndefined()
  })

  it("defaults to top when placement is omitted", () => {
    renderToStaticMarkup(<Toaster />)
    expect(captured.toasterProps?.position).toBe("top-center")
    expect(captured.toasterProps?.containerStyle).toEqual({
      top: "calc(env(safe-area-inset-top, 0px) + 16px)",
    })
  })
})
