import { ToastBar, Toaster as ToasterRaw, type Toast } from "react-hot-toast"

// The wrapper is the one live region. An open Radix dialog sets aria-hidden on
// everything outside it except [aria-live] elements, so toasts stay audible.
// Each toast drops its own role/aria-live, or it would be announced twice.
const NO_LIVE_REGION = {} as Toast["ariaProps"]

const Toaster = () => (
  <div aria-live="polite">
    <ToasterRaw
      position="top-center"
      containerStyle={{
        top: "calc(env(safe-area-inset-top, 0px) + 16px)",
      }}
      toastOptions={{
        className: "",
        error: { duration: 6000 },
      }}
    >
      {(t) => (
        <ToastBar
          toast={{ ...t, ariaProps: NO_LIVE_REGION }}
          style={{
            ...t.style,
            fontWeight: 700,
          }}
        >
          {({ icon, message }) => (
            <>
              {icon}
              {message}
            </>
          )}
        </ToastBar>
      )}
    </ToasterRaw>
  </div>
)

export default Toaster
