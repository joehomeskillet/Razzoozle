import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, beforeEach, test } from "node:test"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"

// The config directory is read once, when the module loads.
const configDir = mkdtempSync(join(tmpdir(), "razzoozle-mcp-"))
process.env.RAHOOT_CONFIG = configDir
writeFileSync(
  join(configDir, "ai-settings.json"),
  JSON.stringify({
    text: {
      activeProvider: "local",
      providers: [
        {
          id: "local",
          kind: "openai-compatible",
          label: "Local",
          baseUrl: "http://localhost:1/v1",
          model: "test",
        },
      ],
    },
    image: { activeProvider: "off", providers: [] },
  }),
)
after(() => rmSync(configDir, { recursive: true }))

const { registerAiTools } = await import("./ai.js")

type Result = { isError?: true; content: { text: string }[] }
const tools = new Map<string, (_args: unknown) => Promise<Result>>()
registerAiTools({
  registerTool: (
    name: string,
    _config: unknown,
    run: (_args: unknown) => Promise<Result>,
  ) => tools.set(name, run),
} as unknown as McpServer)
const generate = (mediaUrl?: string) =>
  tools.get("generate_question")!({ topic: "Bern", type: "drop-pin", mediaUrl })

let modelCalls = 0
beforeEach(() => {
  modelCalls = 0
  globalThis.fetch = async () => {
    modelCalls += 1
    const content = JSON.stringify({
      question: "Wo liegt Bern?",
      hotspots: [{ x: 0.4, y: 0.4, w: 0.1, h: 0.1 }],
    })
    return Response.json({ choices: [{ message: { content } }] })
  }
})

test("a drop-pin question uses the given picture", async () => {
  const result = await generate("/media/karte.webp")
  assert.equal(result.isError, undefined, result.content[0].text)
  assert.deepEqual(JSON.parse(result.content[0].text).media, {
    type: "image",
    url: "/media/karte.webp",
  })
})

for (const mediaUrl of [undefined, "", "karte.webp"]) {
  test(`a drop-pin question is refused with mediaUrl ${JSON.stringify(mediaUrl)}`, async () => {
    const result = await generate(mediaUrl)
    assert.equal(result.isError, true)
    assert.match(result.content[0].text, /mediaUrl must point to an existing picture/)
    assert.equal(modelCalls, 0)
  })
}
