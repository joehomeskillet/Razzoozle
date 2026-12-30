import { createRoot } from "react-dom/client"
import { RichText } from "../../components/RichText"

const root = createRoot(document.getElementById("root")!)
const render = () => root.render(<RichText text={decodeURIComponent(location.hash.slice(1))} />)
window.addEventListener("hashchange", render)
render()
