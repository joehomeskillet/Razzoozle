// Node 22 resolves an explicit test directory as a module entry point.
import { readdirSync } from "node:fs"

const tests = readdirSync(import.meta.dirname).filter((file) => file.endsWith(".test.mjs"))
if (!tests.length) throw new Error("No script tests found")
for (const file of tests.sort()) await import(`./${file}`)
