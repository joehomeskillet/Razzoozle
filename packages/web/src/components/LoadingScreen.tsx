import Loader from "@razzoozle/web/components/Loader"

/** The whole page while the connection, a quiz or a score is on its way. */
const LoadingScreen = ({ text }: { text: string }) => (
  <section
    role="status"
    className="flex h-dvh w-full flex-col items-center justify-center gap-4 px-4 text-center text-field-ink"
  >
    <Loader className="h-20" />
    <p className="text-xl font-bold lg:text-stage-value">{text}</p>
  </section>
)

export default LoadingScreen
