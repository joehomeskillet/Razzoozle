import { fileURLToPath } from "url"
import { defineConfig } from "vitest/config"

const noGfmAutolink = fileURLToPath(
  new URL("./src/utils/noGfmAutolink.ts", import.meta.url),
)

// Minimal web test runner. Mirrors vite.config.ts's workspace aliases without
// pulling in the React/Router/PWA build plugins (not needed for unit tests).
// Pure-TS units run under the default node env; a jsdom env + Testing Library
// can be layered on later for component tests (backlog: web component tests).
export default defineConfig({
  resolve: {
    alias: {
      "@razzoozle/web": fileURLToPath(new URL("./src", import.meta.url)),
      "@razzoozle/common": fileURLToPath(
        new URL("../common/src", import.meta.url),
      ),
      "mdast-util-gfm-autolink-literal": noGfmAutolink,
      "micromark-extension-gfm-autolink-literal": noGfmAutolink,
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    // Aliases only reach packages that vite transforms.
    server: {
      deps: {
        inline: ["remark-gfm", "mdast-util-gfm", "micromark-extension-gfm"],
      },
    },
    // Full-suite transform contention blows the 10s/5s defaults on heavy
    // dynamic imports. The same files finish in about a second when run alone.
    hookTimeout: 60_000,
    testTimeout: 20_000,
  },
})
